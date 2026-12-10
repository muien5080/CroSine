import importlib.util
import io
import json
from pathlib import Path


ROOT = Path(__file__).resolve().parent
SPEC = importlib.util.spec_from_file_location(
    "health_endpoint",
    ROOT / "health.py",
)
ENDPOINT = importlib.util.module_from_spec(SPEC)
assert SPEC.loader is not None
SPEC.loader.exec_module(ENDPOINT)


class _Handler:
    def __init__(self, authorization=None):
        self.headers = {}
        if authorization:
            self.headers["Authorization"] = authorization
        self.wfile = io.BytesIO()
        self.status = None

    def send_response(self, status):
        self.status = status

    def send_header(self, _name, _value):
        return

    def end_headers(self):
        return


def test_health_requires_a_bearer_token(monkeypatch):
    monkeypatch.setattr(
        ENDPOINT,
        "require_user",
        lambda _headers: (None, "Missing bearer token"),
    )
    handler = _Handler()

    ENDPOINT.handler.do_GET(handler)

    assert handler.status == 401
    assert json.loads(handler.wfile.getvalue())["error"] == (
        "Missing bearer token"
    )


def test_health_reports_configuration_after_auth(monkeypatch):
    monkeypatch.setattr(
        ENDPOINT,
        "require_user",
        lambda _headers: ("user-id", None),
    )
    monkeypatch.setattr(
        ENDPOINT,
        "health_status",
        lambda: {"ok": False, "missing": ["GEMINI_API_KEY"]},
    )
    handler = _Handler("Bearer good")

    ENDPOINT.handler.do_GET(handler)

    assert handler.status == 503
    assert json.loads(handler.wfile.getvalue())["missing"] == [
        "GEMINI_API_KEY"
    ]
