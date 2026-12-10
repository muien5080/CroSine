"""Process one uploaded document without accepting file bytes in the request."""

from http.server import BaseHTTPRequestHandler
from functools import lru_cache
import importlib.util
import json
import os
from pathlib import Path
import tempfile
from typing import Any, Callable
from uuid import UUID

from api._lib.auth import auth_error_status, require_admin, require_user
from api._lib.ocr import (
    is_temporary_error,
    parse_csv,
    parse_document,
    parse_xlsx,
)
from api._lib.supabase_admin import get_supabase_admin


ALLOWED_EXTENSIONS = {".pdf", ".csv", ".xlsx", ".png", ".jpg", ".jpeg"}
MAX_REQUEST_BYTES = 4096
OCR_EXTENSIONS = {".pdf", ".png", ".jpg", ".jpeg"}
READABLE_STATUSES = {"uploaded", "failed", "read"}


class DocumentProcessingError(RuntimeError):
    def __init__(
        self,
        message: str,
        *,
        mark_failed: bool = True,
    ) -> None:
        super().__init__(message)
        self.mark_failed = mark_failed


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


def _valid_document_id(value: object) -> bool:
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


def _readable_error(error: Exception) -> str:
    message = str(error).strip()
    return message or error.__class__.__name__


@lru_cache(maxsize=1)
def _extract_document_module():
    endpoint_path = Path(__file__).with_name("extract-document.py")
    spec = importlib.util.spec_from_file_location(
        "extract_document_endpoint",
        endpoint_path,
    )
    if spec is None or spec.loader is None:
        raise RuntimeError("Could not load extraction endpoint")
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


def _run_with_retry(operation: Callable[[], Any]) -> Any:
    try:
        return operation()
    except Exception as error:
        if not is_temporary_error(error):
            raise
        return operation()


def _claim_document(client: Any, document_id: str, status: str) -> bool:
    if status == "reading":
        raise DocumentProcessingError(
            "Document is already being processed",
            mark_failed=False,
        )
    if status not in READABLE_STATUSES:
        raise DocumentProcessingError(f"Document has unsupported status {status!r}")

    response = (
        client.table("documents")
        .update({"status": "reading", "error_message": None})
        .eq("id", document_id)
        .eq("status", status)
        .execute()
    )
    if _response_data(response):
        return True

    current = (
        client.table("documents")
        .select("status")
        .eq("id", document_id)
        .limit(1)
        .execute()
    )
    current_data = _response_data(current)
    if current_data and current_data[0].get("status") == "reading":
        raise DocumentProcessingError(
            "Document is already being processed",
            mark_failed=False,
        )
    raise DocumentProcessingError("Document status changed; retry the request")


def _mark_failed(client: Any, document_id: str, message: str) -> None:
    client.table("documents").update(
        {"status": "failed", "error_message": message}
    ).eq("id", document_id).execute()


def _validate_storage_path(document: dict[str, Any]) -> tuple[str, str]:
    path = document.get("storage_path")
    if not isinstance(path, str):
        raise DocumentProcessingError("Document storage path is missing")

    parts = path.split("/")
    if (
        len(parts) != 3
        or parts[0] != document.get("user_id")
        or parts[1] != document.get("batch_id")
    ):
        raise DocumentProcessingError("Document storage path is invalid")

    suffix = Path(parts[2]).suffix.lower()
    if suffix not in ALLOWED_EXTENSIONS:
        raise DocumentProcessingError("Document file type is not supported")
    return path, suffix


def _ocr_result_has_content(result: dict[str, Any]) -> bool:
    text = result.get("text")
    markdown = result.get("markdown")
    elements = result.get("elements")
    return bool(
        (isinstance(text, str) and text.strip())
        or (isinstance(markdown, str) and markdown.strip())
        or (isinstance(elements, list) and elements)
    )


def _parse_file(file_path: Path, suffix: str) -> str:
    if suffix in OCR_EXTENSIONS:
        parsed = parse_document(file_path)
        if not _ocr_result_has_content(parsed):
            raise DocumentProcessingError("OpenParser returned an empty result")
        return json.dumps(parsed, default=str)

    if suffix == ".csv":
        parsed = parse_csv(file_path)
    else:
        parsed = parse_xlsx(file_path)

    if not parsed.strip():
        raise DocumentProcessingError("Spreadsheet conversion returned an empty result")
    return parsed


def _download_file(client: Any, path: str) -> bytes:
    file_bytes = _run_with_retry(
        lambda: client.storage.from_("documents").download(path)
    )
    if not isinstance(file_bytes, bytes) or not file_bytes:
        raise DocumentProcessingError("Downloaded file is empty or unreadable")
    return file_bytes


def process_document(
    client: Any,
    document_id: str,
    document: dict[str, Any],
    *,
    force_re_read: bool = False,
) -> bool:
    """Process a document and return whether it was already complete."""
    status = document.get("status")
    parsed_text = document.get("parsed_text")
    if (
        not force_re_read
        and status == "read"
        and isinstance(parsed_text, str)
        and parsed_text.strip()
    ):
        return True

    _claim_document(client, document_id, status)
    path, suffix = _validate_storage_path(document)
    file_bytes = _download_file(client, path)

    temp_path = None
    try:
        with tempfile.NamedTemporaryFile(suffix=suffix, delete=False) as temp_file:
            temp_file.write(file_bytes)
            temp_path = temp_file.name

        parsed_text = _run_with_retry(
            lambda: _parse_file(Path(temp_path), suffix)
        ) if suffix in OCR_EXTENSIONS else _parse_file(Path(temp_path), suffix)
    finally:
        if temp_path:
            os.unlink(temp_path)

    if not parsed_text or not parsed_text.strip():
        raise DocumentProcessingError("Document parsing returned an empty result")

    client.table("documents").update(
        {"status": "read", "parsed_text": parsed_text, "error_message": None}
    ).eq("id", document_id).execute()

    document["status"] = "read"
    document["parsed_text"] = parsed_text
    return False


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
                    "id,user_id,batch_id,doc_type,storage_path,status,"
                    "parsed_text"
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
                allowed, reason = require_admin(self.headers)
                if not allowed:
                    _send_json(
                        self,
                        auth_error_status(reason),
                        {"ok": False, "error": reason or "Admin access required"},
                    )
                    return

            if request.get("re_read") is True:
                already_read = process_document(
                    client,
                    document_id,
                    document,
                    force_re_read=True,
                )
            else:
                already_read = process_document(
                    client,
                    document_id,
                    document,
                )
            extracted = _extract_document_module().extract_document(
                client,
                document_id,
                document,
            )
            _send_json(
                self,
                200,
                {
                    "ok": True,
                    "document_id": document_id,
                    "already_read": already_read,
                    "extracted": extracted,
                    "retry_required": not extracted,
                },
            )
        except Exception as error:
            failure_message = _readable_error(error)
            if (
                isinstance(error, DocumentProcessingError)
                and not error.mark_failed
            ):
                _send_json(
                    self,
                    409,
                    {"ok": False, "error": failure_message},
                )
                return
            try:
                if document_id:
                    client = get_supabase_admin()
                    _mark_failed(client, document_id, failure_message)
            except Exception as update_error:
                failure_message = (
                    f"{failure_message}; could not mark document failed: "
                    f"{_readable_error(update_error)}"
                )
            _send_json(self, 500, {"ok": False, "error": failure_message})

    def log_message(self, format: str, *args: object) -> None:
        return
