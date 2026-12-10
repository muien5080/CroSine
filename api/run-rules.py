"""Run deterministic rules for an authenticated user's batch."""

from http.server import BaseHTTPRequestHandler
import json
from typing import Any
from uuid import UUID

from api._lib.auth import auth_error_status, require_admin, require_user
from api._lib.rules import run_rules_step
from api._lib.supabase_admin import get_supabase_admin


MAX_REQUEST_BYTES = 4096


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
        raise ValueError("Request body must contain a batch id")
    parsed = json.loads(handler.rfile.read(content_length))
    if not isinstance(parsed, dict):
        raise ValueError("Request body must be a JSON object")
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
            if not _valid_batch_id(batch_id):
                _send_json(self, 400, {"ok": False, "error": "Invalid batch id"})
                return

            client = get_supabase_admin()
            response = (
                client.table("batches")
                .select("id,user_id")
                .eq("id", batch_id)
                .limit(1)
                .execute()
            )
            batches = _response_data(response)
            if not batches:
                _send_json(self, 404, {"ok": False, "error": "Batch not found"})
                return
            if batches[0].get("user_id") != user_id:
                allowed, reason = require_admin(self.headers)
                if not allowed:
                    _send_json(
                        self,
                        auth_error_status(reason),
                        {"ok": False, "error": reason or "Admin access required"},
                    )
                    return

            result = run_rules_step(client, batch_id)
            _send_json(self, 200, {"ok": True, **result})
        except Exception as error:
            message = str(error).strip() or error.__class__.__name__
            _send_json(self, 500, {"ok": False, "error": message})

    def log_message(self, format: str, *args: object) -> None:
        return
