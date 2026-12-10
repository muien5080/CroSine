"""Serverless admin operations with database-backed authorization."""

from datetime import datetime
from decimal import Decimal, InvalidOperation
from http.server import BaseHTTPRequestHandler
import importlib.util
import json
from pathlib import Path
from typing import Any
from uuid import UUID

from api._lib.auth import auth_error_status, require_admin, require_user
from api._lib.rules import run_rules_step
from api._lib.runtime import run_with_retry
from api._lib.supabase_admin import get_supabase_admin


MAX_REQUEST_BYTES = 8192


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
        raise ValueError("Request body is missing or too large")
    parsed = json.loads(handler.rfile.read(content_length))
    if not isinstance(parsed, dict):
        raise ValueError("Request body must be a JSON object")
    return parsed


def _response_data(response: Any) -> list[dict[str, Any]]:
    data = getattr(response, "data", None)
    return data if isinstance(data, list) else []


def _valid_uuid(value: object) -> bool:
    if not isinstance(value, str):
        return False
    try:
        UUID(value)
    except ValueError:
        return False
    return True


def _valid_number(value: object) -> bool:
    if isinstance(value, bool):
        return False
    try:
        number = Decimal(str(value))
    except (InvalidOperation, ValueError):
        return False
    return number.is_finite()


def _parse_datetime(value: object) -> datetime | None:
    if not isinstance(value, str):
        return None
    try:
        return datetime.fromisoformat(value.replace("Z", "+00:00"))
    except ValueError:
        return None


def _duration_seconds(batch: dict[str, Any], documents: list[dict[str, Any]]) -> float | None:
    started = _parse_datetime(batch.get("created_at"))
    completed = [
        parsed
        for document in documents
        if (parsed := _parse_datetime(document.get("extraction_completed_at")))
    ]
    if started is None or not completed:
        return None
    latest = max(completed)
    return max((latest - started).total_seconds(), 0)


def _load_admin_data(client: Any) -> dict[str, Any]:
    batches = _response_data(
        client.table("batches")
        .select(
            "id,user_id,status,custom_instructions,totals,flagged_count,"
            "needs_review_count,error_message,created_at"
        )
        .execute()
    )
    profiles = _response_data(
        client.table("profiles")
        .select("id,email,company_name")
        .execute()
    )
    documents = _response_data(
        client.table("documents")
        .select(
            "id,batch_id,user_id,doc_type,file_name,storage_path,status,"
            "parsed_text,vendor_name,invoice_number,math_check_passed,"
            "error_message,extraction_completed_at"
        )
        .execute()
    )
    line_items = _response_data(
        client.table("line_items")
        .select(
            "id,document_id,batch_id,user_id,line_number,charge_type,"
            "description,reference_number,quantity,unit,unit_price,"
            "line_total,page_number"
        )
        .execute()
    )
    audit_results = _response_data(
        client.table("audit_results")
        .select(
            "id,line_item_id,batch_id,user_id,status,reason_code,"
            "expected_amount,billed_amount,difference,explanation,"
            "reviewer_decision,reviewed_at"
        )
        .execute()
    )

    profile_by_id = {row["id"]: row for row in profiles if row.get("id")}
    documents_by_batch: dict[str, list[dict[str, Any]]] = {}
    for document in documents:
        documents_by_batch.setdefault(document.get("batch_id"), []).append(document)
    document_by_id = {row["id"]: row for row in documents if row.get("id")}
    line_by_id = {row["id"]: row for row in line_items if row.get("id")}

    audits = []
    for batch in sorted(
        batches,
        key=lambda row: str(row.get("created_at") or ""),
        reverse=True,
    ):
        batch_documents = documents_by_batch.get(batch.get("id"), [])
        profile = profile_by_id.get(batch.get("user_id"), {})
        status = batch.get("status")
        if status in {"uploading", "reading", "checking"}:
            status = "processing"
        if status == "complete" and (batch.get("needs_review_count") or 0) > 0:
            status = "needs_review"
        errors = [
            error
            for error in [
                batch.get("error_message"),
                *(document.get("error_message") for document in batch_documents),
            ]
            if isinstance(error, str) and error.strip()
        ]
        math_failures = [
            {
                "document_id": document.get("id"),
                "file_name": document.get("file_name"),
                "invoice_number": document.get("invoice_number"),
            }
            for document in batch_documents
            if document.get("math_check_passed") is False
        ]
        audits.append(
            {
                "id": batch.get("id"),
                "customer_id": batch.get("user_id"),
                "company": profile.get("company_name") or profile.get("email") or "Customer",
                "email": profile.get("email"),
                "submitted": batch.get("created_at"),
                "status": status,
                "duration_seconds": _duration_seconds(batch, batch_documents),
                "errors": errors,
                "math_failures": math_failures,
                "needs_review_count": batch.get("needs_review_count") or 0,
                "documents": [
                    {
                        "id": document.get("id"),
                        "file_name": document.get("file_name"),
                        "doc_type": document.get("doc_type"),
                        "status": document.get("status"),
                        "error_message": document.get("error_message"),
                        "math_check_passed": document.get("math_check_passed"),
                    }
                    for document in batch_documents
                ],
            }
        )

    review = []
    for result in audit_results:
        if result.get("status") != "needs_review":
            continue
        line = line_by_id.get(result.get("line_item_id"))
        if not line:
            continue
        document = document_by_id.get(line.get("document_id"))
        batch = next(
            (row for row in batches if row.get("id") == line.get("batch_id")),
            {},
        )
        profile = profile_by_id.get(batch.get("user_id"), {})
        review.append(
            {
                "audit_result_id": result.get("id"),
                "line_item_id": line.get("id"),
                "batch_id": line.get("batch_id"),
                "customer_id": line.get("user_id"),
                "company": profile.get("company_name") or profile.get("email") or "Customer",
                "invoice_number": document.get("invoice_number") if document else None,
                "file_name": document.get("file_name") if document else None,
                "raw_text": document.get("parsed_text") if document else "",
                "line_number": line.get("line_number"),
                "charge_type": line.get("charge_type"),
                "description": line.get("description"),
                "reference_number": line.get("reference_number"),
                "quantity": line.get("quantity"),
                "unit": line.get("unit"),
                "unit_price": line.get("unit_price"),
                "line_total": line.get("line_total"),
                "rule": {
                    "status": result.get("status"),
                    "reason_code": result.get("reason_code"),
                    "expected_amount": result.get("expected_amount"),
                    "billed_amount": result.get("billed_amount"),
                    "difference": result.get("difference"),
                    "explanation": result.get("explanation"),
                },
            }
        )

    return {"audits": audits, "review": review}


def _load_one(client: Any, table: str, row_id: str) -> dict[str, Any] | None:
    response = (
        client.table(table)
        .select("*")
        .eq("id", row_id)
        .limit(1)
        .execute()
    )
    rows = _response_data(response)
    return rows[0] if rows else None


def _delete_customer_data(
    client: Any,
    *,
    target_user_id: str,
    actor_id: str,
) -> None:
    batches = _response_data(
        client.table("batches")
        .select("id,report_pdf_path")
        .eq("user_id", target_user_id)
        .execute()
    )
    documents = _response_data(
        client.table("documents")
        .select("storage_path")
        .eq("user_id", target_user_id)
        .execute()
    )

    document_paths = [
        document.get("storage_path")
        for document in documents
        if isinstance(document.get("storage_path"), str)
    ]
    report_paths = [
        batch.get("report_pdf_path")
        for batch in batches
        if isinstance(batch.get("report_pdf_path"), str)
    ]
    if document_paths:
        run_with_retry(
            lambda: client.storage.from_("documents").remove(document_paths)
        )
    if report_paths:
        run_with_retry(
            lambda: client.storage.from_("reports").remove(report_paths)
        )

    client.table("activity_log").delete().eq(
        "actor_id", target_user_id
    ).execute()
    client.table("batches").delete().eq(
        "user_id", target_user_id
    ).execute()
    client.table("profiles").delete().eq(
        "id", target_user_id
    ).execute()
    client.table("activity_log").insert(
        {
            "actor_id": actor_id,
            "action": "delete_customer_data",
            "target_type": "customer",
            "target_id": target_user_id,
            "details_json": {
                "deleted_user_id": target_user_id,
                "document_count": len(documents),
                "batch_count": len(batches),
            },
        }
    ).execute()


def _process_document_module():
    endpoint_path = Path(__file__).with_name("process-document.py")
    spec = importlib.util.spec_from_file_location(
        "process_document_admin",
        endpoint_path,
    )
    if spec is None or spec.loader is None:
        raise RuntimeError("Could not load document processing endpoint")
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


def _extract_document_module():
    endpoint_path = Path(__file__).with_name("extract-document.py")
    spec = importlib.util.spec_from_file_location(
        "extract_document_admin",
        endpoint_path,
    )
    if spec is None or spec.loader is None:
        raise RuntimeError("Could not load extraction endpoint")
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


def _re_read_document(client: Any, document_id: str) -> None:
    document = _load_one(client, "documents", document_id)
    if not document:
        raise ValueError("Document not found")
    processor = _process_document_module()
    processor.process_document(
        client,
        document_id,
        document,
        force_re_read=True,
    )
    _extract_document_module().extract_document(
        client,
        document_id,
        document,
    )
    run_rules_step(client, document["batch_id"])


def _save_and_recheck(
    client: Any,
    *,
    line_item_id: str,
    quantity: object,
    unit_price: object,
    line_total: object,
) -> dict[str, Any]:
    line = _load_one(client, "line_items", line_item_id)
    if not line:
        raise ValueError("Line item not found")
    client.table("line_items").update(
        {
            "quantity": quantity,
            "unit_price": unit_price,
            "line_total": line_total,
        }
    ).eq("id", line_item_id).execute()
    return run_rules_step(client, line["batch_id"])


class handler(BaseHTTPRequestHandler):
    def do_GET(self) -> None:
        allowed, reason = require_admin(self.headers)
        if not allowed:
            status = auth_error_status(reason)
            _send_json(self, status, {"ok": False, "error": reason})
            return
        try:
            _send_json(
                self,
                200,
                {"ok": True, **_load_admin_data(get_supabase_admin())},
            )
        except Exception as error:
            message = str(error).strip() or error.__class__.__name__
            _send_json(self, 500, {"ok": False, "error": message})

    def do_POST(self) -> None:
        try:
            request = _read_request(self)
            action = request.get("action")
            if action == "delete_my_data":
                user_id, auth_error = require_user(self.headers)
                if auth_error:
                    status = auth_error_status(auth_error)
                    _send_json(
                        self,
                        status,
                        {"ok": False, "error": auth_error},
                    )
                    return
                if not _valid_uuid(user_id):
                    _send_json(
                        self,
                        400,
                        {"ok": False, "error": "Invalid authenticated user"},
                    )
                    return
                _delete_customer_data(
                    get_supabase_admin(),
                    target_user_id=user_id,
                    actor_id=user_id,
                )
                _send_json(self, 200, {"ok": True})
                return

            allowed, reason = require_admin(self.headers)
            if not allowed:
                status = auth_error_status(reason)
                _send_json(self, status, {"ok": False, "error": reason})
                return

            client = get_supabase_admin()
            if action == "rerun_rules":
                batch_id = request.get("batch_id")
                if not _valid_uuid(batch_id):
                    _send_json(
                        self,
                        400,
                        {"ok": False, "error": "Invalid batch id"},
                    )
                    return
                result = run_rules_step(client, batch_id)
                _send_json(self, 200, {"ok": True, **result})
                return

            if action == "save_and_recheck":
                line_item_id = request.get("line_item_id")
                quantity = request.get("quantity")
                unit_price = request.get("unit_price")
                line_total = request.get("line_total")
                if (
                    not _valid_uuid(line_item_id)
                    or not _valid_number(quantity)
                    or not _valid_number(unit_price)
                    or not _valid_number(line_total)
                ):
                    _send_json(
                        self,
                        400,
                        {"ok": False, "error": "Invalid line correction"},
                    )
                    return
                result = _save_and_recheck(
                    client,
                    line_item_id=line_item_id,
                    quantity=quantity,
                    unit_price=unit_price,
                    line_total=line_total,
                )
                _send_json(self, 200, {"ok": True, **result})
                return

            if action == "re_read_document":
                document_id = request.get("document_id")
                if not _valid_uuid(document_id):
                    _send_json(
                        self,
                        400,
                        {"ok": False, "error": "Invalid document id"},
                    )
                    return
                _re_read_document(client, document_id)
                _send_json(self, 200, {"ok": True})
                return

            if action == "delete_customer":
                batch_id = request.get("batch_id")
                if not _valid_uuid(batch_id):
                    _send_json(
                        self,
                        400,
                        {"ok": False, "error": "Invalid batch id"},
                    )
                    return
                batch = _load_one(client, "batches", batch_id)
                if not batch:
                    _send_json(
                        self,
                        404,
                        {"ok": False, "error": "Batch not found"},
                    )
                    return
                target_user_id = batch.get("user_id")
                if not _valid_uuid(target_user_id):
                    _send_json(
                        self,
                        500,
                        {"ok": False, "error": "Batch owner is invalid"},
                    )
                    return
                admin_user_id, auth_error = require_user(self.headers)
                if auth_error or not admin_user_id:
                    _send_json(
                        self,
                        auth_error_status(auth_error),
                        {"ok": False, "error": auth_error or "Admin access required"},
                    )
                    return
                _delete_customer_data(
                    client,
                    target_user_id=target_user_id,
                    actor_id=admin_user_id,
                )
                _send_json(self, 200, {"ok": True})
                return

            _send_json(self, 400, {"ok": False, "error": "Unknown action"})
        except Exception as error:
            message = str(error).strip() or error.__class__.__name__
            _send_json(self, 500, {"ok": False, "error": message})

    def log_message(self, format: str, *args: object) -> None:
        return
