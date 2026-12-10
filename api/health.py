"""Health endpoint for the Vercel Python backend."""

from http.server import BaseHTTPRequestHandler
import json

from api._lib.auth import auth_error_status, require_user
from api._lib.rules import missing_required_env


def health_status() -> dict[str, object]:
    missing = missing_required_env()
    if missing:
        return {"ok": False, "missing": missing}
    return {"ok": True}


class handler(BaseHTTPRequestHandler):
    def do_GET(self) -> None:
        _user_id, auth_error = require_user(self.headers)
        if auth_error:
            status = auth_error_status(auth_error)
            body = json.dumps(
                {"ok": False, "error": auth_error}
            ).encode("utf-8")
            self.send_response(status)
            self.send_header("Content-Type", "application/json")
            self.send_header("Content-Length", str(len(body)))
            self.end_headers()
            self.wfile.write(body)
            return

        status = health_status()
        body = json.dumps(status).encode("utf-8")
        self.send_response(200 if status["ok"] else 503)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def log_message(self, format: str, *args: object) -> None:
        return
