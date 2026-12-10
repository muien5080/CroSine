"""Extract invoice or contract data from a document that has been read."""

from datetime import datetime, timezone
from decimal import Decimal, InvalidOperation
from http.server import BaseHTTPRequestHandler
import json
import logging
import os
from typing import Any
from uuid import UUID

from api._lib.auth import auth_error_status, require_user
from api._lib.llm import generate_json, is_retryable_error
from api._lib.supabase_admin import get_supabase_admin


MAX_REQUEST_BYTES = 4096
FREE_TIER_WARNING = (
    "Real customer documents must not be processed on the free Gemini tier."
)
CHARGE_ALIASES = {
    "fsc": "fuel",
    "fuel adj": "fuel",
    "fuel surcharge": "fuel",
}


def _nullable(type_name: str, *, format_name: str | None = None) -> dict[str, Any]:
    schema: dict[str, Any] = {"type": type_name, "nullable": True}
    if format_name:
        schema["format"] = format_name
    return schema


def _object(
    properties: dict[str, Any],
    required: list[str],
) -> dict[str, Any]:
    return {
        "type": "OBJECT",
        "properties": properties,
        "required": required,
        "additional_properties": False,
    }


INVOICE_SCHEMA = _object(
    {
        "vendor": _nullable("STRING"),
        "invoice_number": _nullable("STRING"),
        "invoice_date": _nullable("STRING", format_name="date"),
        "currency": _nullable("STRING"),
        "subtotal": _nullable("NUMBER"),
        "taxes_and_fees": _nullable("NUMBER"),
        "total": _nullable("NUMBER"),
        "line_items": {
            "type": "ARRAY",
            "items": _object(
                {
                    "reference_or_load_number": _nullable("STRING"),
                    "charge_type": _nullable("STRING"),
                    "description": _nullable("STRING"),
                    "quantity": _nullable("NUMBER"),
                    "unit": _nullable("STRING"),
                    "unit_price": _nullable("NUMBER"),
                    "line_total": _nullable("NUMBER"),
                    "page_number": _nullable("INTEGER"),
                    "confidence": {
                        "type": "NUMBER",
                        "minimum": 0,
                        "maximum": 1,
                    },
                },
                [
                    "reference_or_load_number",
                    "charge_type",
                    "description",
                    "quantity",
                    "unit",
                    "unit_price",
                    "line_total",
                    "page_number",
                    "confidence",
                ],
            ),
        },
    },
    [
        "vendor",
        "invoice_number",
        "invoice_date",
        "currency",
        "subtotal",
        "taxes_and_fees",
        "total",
        "line_items",
    ],
)


CONTRACT_SCHEMA = _object(
    {
        "contract_terms": {
            "type": "ARRAY",
            "items": _object(
                {
                    "item_key": _nullable("STRING"),
                    "description": _nullable("STRING"),
                    "unit": _nullable("STRING"),
                    "unit_price": _nullable("NUMBER"),
                    "effective_from": _nullable("STRING", format_name="date"),
                    "effective_to": _nullable("STRING", format_name="date"),
                    "fuel_surcharge_rule": {
                        "type": "OBJECT",
                        "nullable": True,
                        "properties": {
                            "rule": _nullable("STRING"),
                            "percentage": _nullable("NUMBER"),
                            "basis": _nullable("STRING"),
                        },
                        "required": ["rule", "percentage", "basis"],
                        "additional_properties": False,
                    },
                    "free_detention_hours": _nullable("NUMBER"),
                },
                [
                    "item_key",
                    "description",
                    "unit",
                    "unit_price",
                    "effective_from",
                    "effective_to",
                    "fuel_surcharge_rule",
                    "free_detention_hours",
                ],
            ),
        },
    },
    ["contract_terms"],
)


def build_prompt(parsed_text: str, doc_type: str) -> str:
    """Build a fact-only extraction prompt for an invoice or contract."""
    document_kind = "invoice" if doc_type == "invoice" else "contract or rate sheet"
    return (
        "Extract only information explicitly written in the source document below. "
        f"The document is a {document_kind}. "
        "Return null for any field that is unclear or not written. "
        "Never calculate, infer, or guess missing numbers, dates, names, units, "
        "or other values. Do not use information from outside the document. "
        "Return every invoice line or every contract term present in the document. "
        "For invoice line confidence, return a number from 0 to 1 representing "
        "confidence in the extracted line. "
        "Do not add commentary or markdown.\n\n"
        "SOURCE DOCUMENT:\n"
        f"{parsed_text}"
    )


def _response_data(response: Any) -> list[dict[str, Any]]:
    data = getattr(response, "data", None)
    return data if isinstance(data, list) else []


def _valid_document_id(value: object) -> bool:
    if not isinstance(value, str):
        return False
    try:
        UUID(value)
    except ValueError:
        return False
    return True


def _send_json(handler: BaseHTTPRequestHandler, status: int, body: dict) -> None:
    payload = json.dumps(body).encode("utf-8")
    handler.send_response(status)
    handler.send_header("Content-Type", "application/json")
    handler.send_header("Content-Length", str(len(payload)))
    handler.end_headers()
    handler.wfile.write(payload)


def _read_request(handler: BaseHTTPRequestHandler) -> dict:
    content_length = int(handler.headers.get("Content-Length", "0"))
    if content_length <= 0 or content_length > MAX_REQUEST_BYTES:
        raise ValueError("Request body must contain a document id")
    body = handler.rfile.read(content_length)
    parsed = json.loads(body)
    if not isinstance(parsed, dict):
        raise ValueError("Request body must be a JSON object")
    return parsed


def _log_free_tier_warning(client: Any, document: dict[str, Any]) -> None:
    logging.warning(FREE_TIER_WARNING)
    client.table("activity_log").insert(
        {
            "actor_id": document["user_id"],
            "action": "gemini_free_tier_warning",
            "target_type": "document",
            "target_id": document["id"],
            "details_json": {
                "warning": FREE_TIER_WARNING,
                "document_id": document["id"],
                "batch_id": document["batch_id"],
            },
        }
    ).execute()


def _mark_retry(client: Any, document_id: str, message: str) -> None:
    client.table("documents").update(
        {
            "status": "read",
            "extraction_retry_required": True,
            "extraction_completed_at": None,
            "error_message": message,
        }
    ).eq("id", document_id).execute()


def _decimal(value: Any) -> Decimal | None:
    if value is None or isinstance(value, bool):
        return None
    try:
        return Decimal(str(value))
    except (InvalidOperation, ValueError):
        return None


def math_check_passed(data: dict[str, Any]) -> bool:
    """Check invoice totals using exact decimal arithmetic."""
    subtotal = _decimal(data.get("subtotal"))
    taxes_and_fees = _decimal(data.get("taxes_and_fees"))
    total = _decimal(data.get("total"))
    line_items = data.get("line_items")
    if (
        subtotal is None
        or taxes_and_fees is None
        or total is None
        or not isinstance(line_items, list)
    ):
        return False

    line_sum = Decimal("0")
    for item in line_items:
        if not isinstance(item, dict):
            return False
        line_total = _decimal(item.get("line_total"))
        if line_total is None:
            return False
        line_sum += line_total

    cent = Decimal("0.01")
    return (
        abs(line_sum - subtotal) <= cent
        and abs(subtotal + taxes_and_fees - total) <= cent
    )


def normalize_charge_names(line_items: list[dict[str, Any]]) -> None:
    """Normalize only the explicitly supported fuel charge aliases."""
    for item in line_items:
        charge_type = item.get("charge_type")
        if isinstance(charge_type, str):
            alias = charge_type.strip().lower()
            if alias in CHARGE_ALIASES:
                item["charge_type"] = CHARGE_ALIASES[alias]


def _save_invoice(
    client: Any,
    document: dict[str, Any],
    data: dict[str, Any],
) -> None:
    line_items = data.get("line_items")
    if not isinstance(line_items, list):
        raise ValueError("Gemini invoice response has no line_items array")

    normalized = [
        item for item in line_items if isinstance(item, dict)
    ]
    normalize_charge_names(normalized)
    passed = math_check_passed(data)
    completed_at = datetime.now(timezone.utc).isoformat()

    client.table("line_items").delete().eq(
        "document_id", document["id"]
    ).execute()
    rows = []
    for line_number, item in enumerate(normalized, start=1):
        confidence = item.get("confidence")
        if (
            isinstance(confidence, bool)
            or not isinstance(confidence, (int, float))
            or not 0 <= confidence <= 1
        ):
            confidence = None
        rows.append(
            {
                "document_id": document["id"],
                "batch_id": document["batch_id"],
                "user_id": document["user_id"],
                "line_number": line_number,
                "charge_type": item.get("charge_type"),
                "description": item.get("description"),
                "reference_number": item.get("reference_or_load_number"),
                "quantity": item.get("quantity"),
                "unit": item.get("unit"),
                "unit_price": item.get("unit_price"),
                "line_total": item.get("line_total"),
                "confidence": confidence,
                "page_number": item.get("page_number"),
            }
        )
    if rows:
        client.table("line_items").insert(rows).execute()

    client.table("documents").update(
        {
            "vendor_name": data.get("vendor"),
            "invoice_number": data.get("invoice_number"),
            "invoice_date": data.get("invoice_date"),
            "currency": data.get("currency"),
            "subtotal": data.get("subtotal"),
            "taxes_and_fees": data.get("taxes_and_fees"),
            "total_billed": data.get("total"),
            "math_check_passed": passed,
            "extraction_retry_required": False,
            "extraction_completed_at": completed_at,
            "error_message": None,
        }
    ).eq("id", document["id"]).execute()


def _save_contract(
    client: Any,
    document: dict[str, Any],
    data: dict[str, Any],
) -> None:
    terms = data.get("contract_terms")
    if not isinstance(terms, list):
        raise ValueError("Gemini contract response has no contract_terms array")

    completed_at = datetime.now(timezone.utc).isoformat()
    client.table("contract_terms").delete().eq(
        "document_id", document["id"]
    ).execute()
    rows = []
    for term in terms:
        if not isinstance(term, dict) or term.get("item_key") is None:
            continue
        fuel_rule = term.get("fuel_surcharge_rule")
        if fuel_rule is not None and not isinstance(fuel_rule, dict):
            raise ValueError("Gemini fuel_surcharge_rule is not an object")
        rows.append(
            {
                "document_id": document["id"],
                "batch_id": document["batch_id"],
                "user_id": document["user_id"],
                "item_key": term["item_key"],
                "description": term.get("description"),
                "unit": term.get("unit"),
                "unit_price": term.get("unit_price"),
                "effective_from": term.get("effective_from"),
                "effective_to": term.get("effective_to"),
                "fuel_rule_json": fuel_rule,
                "free_detention_hours": term.get("free_detention_hours"),
            }
        )
    if rows:
        client.table("contract_terms").insert(rows).execute()

    client.table("documents").update(
        {
            "extraction_retry_required": False,
            "extraction_completed_at": completed_at,
            "error_message": None,
        }
    ).eq("id", document["id"]).execute()


def _batch_documents(client: Any, batch_id: str) -> list[dict[str, Any]]:
    response = (
        client.table("documents")
        .select(
            "id,status,extraction_retry_required,"
            "extraction_completed_at"
        )
        .eq("batch_id", batch_id)
        .execute()
    )
    return _response_data(response)


def call_rules_step(client: Any, batch_id: str) -> Any:
    """Call the rules step through the shared rules module."""
    from api._lib.rules import run_rules_step

    return run_rules_step(client, batch_id)


def _start_rules_if_batch_complete(client: Any, batch_id: str) -> bool:
    documents = _batch_documents(client, batch_id)
    if not documents or any(
        document.get("status") != "read"
        or document.get("extraction_retry_required") is not False
        or document.get("extraction_completed_at") is None
        for document in documents
    ):
        return False

    response = (
        client.table("batches")
        .update({"status": "checking"})
        .eq("id", batch_id)
        .eq("status", "reading")
        .execute()
    )
    if not _response_data(response):
        return False
    call_rules_step(client, batch_id)
    return True


def extract_document(
    client: Any,
    document_id: str,
    document: dict[str, Any],
) -> bool:
    """Extract one read document and return whether extraction succeeded."""
    parsed_text = document.get("parsed_text")
    doc_type = document.get("doc_type")
    if not isinstance(parsed_text, str) or not parsed_text.strip():
        raise ValueError("Document is missing parsed text")
    if doc_type not in {"invoice", "contract"}:
        raise ValueError(f"Unsupported document type {doc_type!r}")

    if os.environ.get("GEMINI_TIER", "").lower() == "free":
        _log_free_tier_warning(client, document)

    schema = INVOICE_SCHEMA if doc_type == "invoice" else CONTRACT_SCHEMA
    try:
        data = generate_json(build_prompt(parsed_text, doc_type), schema)
    except Exception as error:
        if is_retryable_error(error):
            _mark_retry(
                client,
                document_id,
                "Gemini extraction retry required after transient error",
            )
            return False
        raise

    if doc_type == "invoice":
        _save_invoice(client, document, data)
    else:
        _save_contract(client, document, data)

    _start_rules_if_batch_complete(client, document["batch_id"])
    return True


class handler(BaseHTTPRequestHandler):
    def do_POST(self) -> None:
        document_id = None
        user_id, auth_error = require_user(self.headers)
        if auth_error:
            status = auth_error_status(auth_error)
            _send_json(self, status, {"ok": False, "error": auth_error})
            return

        try:
            request = _read_request(self)
            document_id = request.get("document_id")
            if not _valid_document_id(document_id):
                _send_json(self, 400, {"ok": False, "error": "Invalid document id"})
                return

            client = get_supabase_admin()
            response = (
                client.table("documents")
                .select(
                    "id,user_id,batch_id,doc_type,status,parsed_text,"
                    "extraction_retry_required"
                )
                .eq("id", document_id)
                .limit(1)
                .execute()
            )
            documents = _response_data(response)
            if not documents:
                _send_json(self, 404, {"ok": False, "error": "Document not found"})
                return

            document = documents[0]
            if document.get("user_id") != user_id:
                _send_json(
                    self,
                    403,
                    {"ok": False, "error": "Document access denied"},
                )
                return
            if document.get("status") != "read":
                _send_json(
                    self,
                    409,
                    {"ok": False, "error": "Document is not ready for extraction"},
                )
                return

            extracted = extract_document(client, document_id, document)
            _send_json(
                self,
                200,
                {
                    "ok": True,
                    "document_id": document_id,
                    "extracted": extracted,
                    "retry_required": not extracted,
                },
            )
        except Exception as error:
            message = str(error).strip() or error.__class__.__name__
            if document_id:
                try:
                    client = get_supabase_admin()
                    client.table("documents").update(
                        {"status": "failed", "error_message": message}
                    ).eq("id", document_id).execute()
                except Exception as update_error:
                    message = (
                        f"{message}; could not mark document failed: "
                        f"{str(update_error).strip() or update_error.__class__.__name__}"
                    )
            _send_json(self, 500, {"ok": False, "error": message})

    def log_message(self, format: str, *args: object) -> None:
        return
