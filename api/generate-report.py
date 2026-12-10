"""Generate private audit reports and signed download URLs."""

from http.server import BaseHTTPRequestHandler
from io import BytesIO
import json
from datetime import datetime
from decimal import Decimal, InvalidOperation
from typing import Any
from uuid import UUID

from api._lib.auth import auth_error_status, require_user
from api._lib.report import (
    ReportLine,
    build_dispute_message,
    build_summary,
    create_audit_pdf_report,
    csv_report_bytes,
)
from api._lib.runtime import run_with_retry
from api._lib.supabase_admin import get_supabase_admin


MAX_REQUEST_BYTES = 4096
SIGNED_URL_SECONDS = 60
VALID_MODES = {"pdf", "csv", "dispute"}
REASON_LABELS = {
    "MATCH": "Exact match",
    "WITHIN_TOLERANCE": "Within tolerance",
    "PRICE_ABOVE_CONTRACT": "Billed above contract rate",
    "RATE_OVERCHARGE": "Billed above contract rate",
    "DUPLICATE_INVOICE": "Duplicate invoice number",
    "UNAPPROVED_EXTRA_CHARGE": "Unapproved charge",
    "UNAPPROVED_CHARGE": "Unapproved charge",
    "FUEL_SURCHARGE_MISMATCH": "Wrong fuel surcharge",
    "FUEL_SURCHARGE_ERROR": "Wrong fuel surcharge",
    "MATH_MISMATCH": "Line math does not add up",
    "LOW_CONFIDENCE_MATCH": "Missing clear receipt",
    "NEEDS_RECEIPT_CHECK": "Missing clear receipt",
    "SPOT_QUOTE_CHECK": "Spot quote needs verification",
}


class ReportError(RuntimeError):
    def __init__(self, status: int, message: str) -> None:
        super().__init__(message)
        self.status = status


def _send_json(handler: BaseHTTPRequestHandler, status: int, body: dict) -> None:
    payload = json.dumps(body).encode("utf-8")
    handler.send_response(status)
    handler.send_header("Content-Type", "application/json")
    handler.send_header("Content-Length", str(len(payload)))
    handler.end_headers()
    handler.wfile.write(payload)


def _send_text(handler: BaseHTTPRequestHandler, status: int, text: str) -> None:
    payload = text.encode("utf-8")
    handler.send_response(status)
    handler.send_header("Content-Type", "text/plain; charset=utf-8")
    handler.send_header("Content-Length", str(len(payload)))
    handler.end_headers()
    handler.wfile.write(payload)


def _read_request(handler: BaseHTTPRequestHandler) -> dict:
    content_length = int(handler.headers.get("Content-Length", "0"))
    if content_length <= 0 or content_length > MAX_REQUEST_BYTES:
        raise ReportError(400, "Request body must contain a batch id")
    parsed = json.loads(handler.rfile.read(content_length))
    if not isinstance(parsed, dict):
        raise ReportError(400, "Request body must be a JSON object")
    return parsed


def _valid_batch_id(value: object) -> bool:
    if not isinstance(value, str):
        return False
    try:
        UUID(value)
    except ValueError:
        return False
    return True


def _response_data(response: Any) -> list[dict[str, Any]]:
    data = getattr(response, "data", None)
    return data if isinstance(data, list) else []


def _decimal(value: Any) -> Decimal:
    if value is None or isinstance(value, bool):
        return Decimal("0")
    try:
        decimal_value = Decimal(str(value))
        return decimal_value if decimal_value.is_finite() else Decimal("0")
    except (InvalidOperation, ValueError):
        return Decimal("0")


def _format_date(value: Any) -> str:
    if not isinstance(value, str) or not value.strip():
        return "Date unavailable"
    try:
        parsed = datetime.fromisoformat(value.replace("Z", "+00:00"))
    except ValueError:
        return "Date unavailable"
    return f"{parsed.strftime('%B')} {parsed.day}, {parsed.year}"


def _reason_label(value: Any) -> str:
    if not isinstance(value, str) or not value:
        return "Additional review required"
    return REASON_LABELS.get(value, "Additional review required")


def _load_rows(
    client: Any,
    table: str,
    fields: str,
    batch_id: str,
) -> list[dict[str, Any]]:
    response = (
        client.table(table)
        .select(fields)
        .eq("batch_id", batch_id)
        .execute()
    )
    return _response_data(response)


def _build_report_lines(
    audit_results: list[dict[str, Any]],
    line_items: list[dict[str, Any]],
    documents: list[dict[str, Any]],
) -> tuple[list[ReportLine], list[ReportLine], list[ReportLine]]:
    items_by_id = {
        item.get("id"): item
        for item in line_items
        if item.get("id")
    }
    documents_by_id = {
        document.get("id"): document
        for document in documents
        if document.get("id")
    }
    table_lines: list[ReportLine] = []
    flagged_lines: list[ReportLine] = []
    needs_review_lines: list[ReportLine] = []

    for result in audit_results:
        decision = result.get("reviewer_decision")
        if decision == "approved":
            continue

        item = items_by_id.get(result.get("line_item_id"))
        if item is None:
            raise RuntimeError("An audit result is missing its invoice line.")
        document = documents_by_id.get(item.get("document_id"))
        if document is None:
            raise RuntimeError("An invoice line is missing its document.")

        billed = _decimal(
            result.get("billed_amount")
            if result.get("billed_amount") is not None
            else item.get("line_total")
        )
        agreed = _decimal(result.get("expected_amount"))
        difference = (
            _decimal(result.get("difference"))
            if result.get("difference") is not None
            else billed - agreed
        )
        line = ReportLine(
            invoice=str(
                document.get("invoice_number")
                or document.get("file_name")
                or "Unknown invoice"
            ),
            carrier=str(document.get("vendor_name") or "Unknown carrier"),
            charge=str(
                item.get("charge_type")
                or item.get("description")
                or "Charge"
            ),
            agreed_price=agreed,
            billed_price=billed,
            difference=difference,
            reason=_reason_label(result.get("reason_code")),
            status="Confirmed" if decision == "confirmed" else "Flagged",
            explanation=str(result.get("explanation") or ""),
        )

        if result.get("status") == "flagged":
            flagged_lines.append(line)
        if (
            result.get("status") == "flagged"
            or decision == "confirmed"
        ):
            table_lines.append(line)
        if result.get("status") == "needs_review":
            needs_review_lines.append(line)

    return table_lines, flagged_lines, needs_review_lines


def _signed_url(storage: Any, path: str, download_name: str) -> str:
    response = storage.create_signed_url(
        path,
        SIGNED_URL_SECONDS,
        {"download": download_name},
    )
    if isinstance(response, dict):
        signed_url = response.get("signedURL") or response.get("signedUrl")
    else:
        signed_url = getattr(response, "signedURL", None)
        if not signed_url:
            signed_url = getattr(response, "signedUrl", None)
    if not isinstance(signed_url, str) or not signed_url:
        raise RuntimeError("Supabase did not return a signed report URL.")
    return signed_url


def _upload_and_sign(
    client: Any,
    *,
    path: str,
    content: bytes,
    content_type: str,
    download_name: str,
) -> str:
    storage = client.storage.from_("reports")
    run_with_retry(
        lambda: storage.upload(
            path,
            content,
            {
                "content-type": content_type,
                "upsert": "true",
            },
        )
    )
    return run_with_retry(
        lambda: _signed_url(storage, path, download_name)
    )


def generate_report(
    client: Any,
    batch_id: str,
    user_id: str,
    mode: str,
) -> dict[str, Any] | str:
    """Generate one report mode and return its response payload."""
    if mode not in VALID_MODES:
        raise ReportError(400, "Unsupported report mode")

    batch_response = (
        client.table("batches")
        .select(
            "id,user_id,status,custom_instructions,totals,"
            "flagged_count,needs_review_count,created_at"
        )
        .eq("id", batch_id)
        .limit(1)
        .execute()
    )
    batches = _response_data(batch_response)
    if not batches:
        raise ReportError(404, "Batch not found")
    batch = batches[0]
    if batch.get("user_id") != user_id:
        raise ReportError(403, "Batch does not belong to this user")

    profile_response = (
        client.table("profiles")
        .select("company_name")
        .eq("id", user_id)
        .limit(1)
        .execute()
    )
    profiles = _response_data(profile_response)
    company_name = (
        profiles[0].get("company_name")
        if profiles and profiles[0].get("company_name")
        else "Your company"
    )

    documents = _load_rows(
        client,
        "documents",
        "id,batch_id,user_id,doc_type,file_name,vendor_name,"
        "invoice_number",
        batch_id,
    )
    line_items = _load_rows(
        client,
        "line_items",
        "id,batch_id,user_id,document_id,line_number,charge_type,"
        "description,reference_number,line_total",
        batch_id,
    )
    audit_results = _load_rows(
        client,
        "audit_results",
        "id,batch_id,user_id,line_item_id,status,reason_code,"
        "expected_amount,billed_amount,difference,explanation,"
        "reviewer_decision",
        batch_id,
    )
    table_lines, flagged_lines, needs_review_lines = _build_report_lines(
        audit_results,
        line_items,
        documents,
    )

    if mode == "dispute":
        return build_dispute_message(flagged_lines)

    base_path = f"{user_id}/{batch_id}"
    if mode == "csv":
        csv_path = f"{base_path}/flagged-lines.csv"
        signed_url = _upload_and_sign(
            client,
            path=csv_path,
            content=csv_report_bytes(flagged_lines),
            content_type="text/csv; charset=utf-8",
            download_name=f"crosine-audit-{batch_id}-flagged-lines.csv",
        )
        return {
            "ok": True,
            "signed_url": signed_url,
            "path": csv_path,
        }

    totals = batch.get("totals")
    totals = totals if isinstance(totals, dict) else {}
    billed = _decimal(totals.get("billed"))
    expected = _decimal(totals.get("expected"))
    overbilled = _decimal(totals.get("overbilled"))
    summary = build_summary(
        billed=billed,
        expected=expected,
        overbilled=overbilled,
        flagged_count=len(flagged_lines),
        needs_review_count=len(needs_review_lines),
    )
    pdf_output = BytesIO()
    create_audit_pdf_report(
        pdf_output,
        company_name=str(company_name),
        report_date=_format_date(batch.get("created_at")),
        billed=billed,
        expected=expected,
        overbilled=overbilled,
        flagged_count=len(flagged_lines),
        needs_review_count=len(needs_review_lines),
        summary=summary,
        lines=table_lines,
        needs_review_lines=needs_review_lines,
    )

    report_path = f"{base_path}/report.pdf"
    signed_url = _upload_and_sign(
        client,
        path=report_path,
        content=pdf_output.getvalue(),
        content_type="application/pdf",
        download_name=f"crosine-audit-{batch_id}-report.pdf",
    )
    client.table("batches").update(
        {"report_pdf_path": report_path}
    ).eq("id", batch_id).execute()
    return {
        "ok": True,
        "signed_url": signed_url,
        "path": report_path,
    }


class handler(BaseHTTPRequestHandler):
    def do_POST(self) -> None:
        user_id, auth_error = require_user(self.headers)
        if auth_error:
            status = auth_error_status(auth_error)
            _send_json(self, status, {"ok": False, "error": auth_error})
            return

        try:
            request = _read_request(self)
            batch_id = request.get("batch_id")
            mode = request.get("mode", "pdf")
            if not _valid_batch_id(batch_id):
                raise ReportError(400, "Invalid batch id")
            if not isinstance(mode, str):
                raise ReportError(400, "Invalid report mode")

            result = generate_report(
                get_supabase_admin(),
                batch_id,
                user_id,
                mode,
            )
            if mode == "dispute":
                _send_text(self, 200, result)
            else:
                _send_json(self, 200, result)
        except ReportError as error:
            _send_json(self, error.status, {"ok": False, "error": str(error)})
        except json.JSONDecodeError:
            _send_json(self, 400, {"ok": False, "error": "Invalid JSON body"})
        except Exception as error:
            message = str(error).strip() or error.__class__.__name__
            _send_json(self, 500, {"ok": False, "error": message})

    def log_message(self, format: str, *args: object) -> None:
        return
