import importlib.util
import io
import json
from pathlib import Path


ROOT = Path(__file__).resolve().parent
SPEC = importlib.util.spec_from_file_location(
    "admin_endpoint",
    ROOT / "admin.py",
)
ENDPOINT = importlib.util.module_from_spec(SPEC)
assert SPEC.loader is not None
SPEC.loader.exec_module(ENDPOINT)


class _Handler:
    def __init__(self, body=None):
        encoded = json.dumps(body or {}).encode("utf-8")
        self.headers = {
            "Authorization": "Bearer good",
            "Content-Length": str(len(encoded)),
        }
        self.rfile = io.BytesIO(encoded)
        self.wfile = io.BytesIO()
        self.status = None

    def send_response(self, status):
        self.status = status

    def send_header(self, _name, _value):
        return

    def end_headers(self):
        return


def test_admin_can_load_admin_data(monkeypatch):
    monkeypatch.setattr(
        ENDPOINT,
        "require_admin",
        lambda _headers: (True, None),
    )
    monkeypatch.setattr(ENDPOINT, "get_supabase_admin", lambda: object())
    monkeypatch.setattr(
        ENDPOINT,
        "_load_admin_data",
        lambda _client: {"audits": [], "review": []},
    )

    handler = _Handler()
    ENDPOINT.handler.do_GET(handler)

    assert handler.status == 200
    assert json.loads(handler.wfile.getvalue())["ok"] is True


def test_normal_user_is_refused_admin_data(monkeypatch):
    monkeypatch.setattr(
        ENDPOINT,
        "require_admin",
        lambda _headers: (False, "Admin access required"),
    )

    handler = _Handler()
    ENDPOINT.handler.do_GET(handler)

    assert handler.status == 403
    assert json.loads(handler.wfile.getvalue())["error"] == "Admin access required"


def test_normal_user_is_refused_admin_action(monkeypatch):
    monkeypatch.setattr(
        ENDPOINT,
        "require_admin",
        lambda _headers: (False, "Admin access required"),
    )

    handler = _Handler(
        {
            "action": "rerun_rules",
            "batch_id": "11111111-1111-1111-1111-111111111111",
        }
    )
    ENDPOINT.handler.do_POST(handler)

    assert handler.status == 403
    assert json.loads(handler.wfile.getvalue())["error"] == "Admin access required"


def test_admin_can_rerun_rules(monkeypatch):
    monkeypatch.setattr(
        ENDPOINT,
        "require_admin",
        lambda _headers: (True, None),
    )
    monkeypatch.setattr(ENDPOINT, "get_supabase_admin", lambda: object())
    monkeypatch.setattr(
        ENDPOINT,
        "run_rules_step",
        lambda _client, batch_id: {
            "batch_id": batch_id,
            "status": "complete",
        },
    )

    handler = _Handler(
        {
            "action": "rerun_rules",
            "batch_id": "11111111-1111-1111-1111-111111111111",
        }
    )
    ENDPOINT.handler.do_POST(handler)

    assert handler.status == 200
    assert json.loads(handler.wfile.getvalue())["status"] == "complete"


def test_customer_can_delete_own_data(monkeypatch):
    user_id = "11111111-1111-1111-1111-111111111111"
    calls = []
    monkeypatch.setattr(
        ENDPOINT,
        "require_user",
        lambda _headers: (user_id, None),
    )
    monkeypatch.setattr(ENDPOINT, "get_supabase_admin", lambda: object())
    monkeypatch.setattr(
        ENDPOINT,
        "_delete_customer_data",
        lambda _client, **kwargs: calls.append(kwargs),
    )

    handler = _Handler({"action": "delete_my_data"})
    ENDPOINT.handler.do_POST(handler)

    assert handler.status == 200
    assert calls == [{"target_user_id": user_id, "actor_id": user_id}]


def test_admin_delete_customer_derives_owner_from_batch(monkeypatch):
    batch_owner = "22222222-2222-2222-2222-222222222222"
    admin_user = "11111111-1111-1111-1111-111111111111"
    calls = []
    monkeypatch.setattr(
        ENDPOINT,
        "require_admin",
        lambda _headers: (True, None),
    )
    monkeypatch.setattr(
        ENDPOINT,
        "require_user",
        lambda _headers: (admin_user, None),
    )
    monkeypatch.setattr(ENDPOINT, "get_supabase_admin", lambda: object())
    monkeypatch.setattr(
        ENDPOINT,
        "_load_one",
        lambda _client, table, row_id: (
            {"id": row_id, "user_id": batch_owner}
            if table == "batches"
            else None
        ),
    )
    monkeypatch.setattr(
        ENDPOINT,
        "_delete_customer_data",
        lambda _client, **kwargs: calls.append(kwargs),
    )

    handler = _Handler(
        {
            "action": "delete_customer",
            "batch_id": "33333333-3333-3333-3333-333333333333",
            "user_id": "44444444-4444-4444-4444-444444444444",
        }
    )
    ENDPOINT.handler.do_POST(handler)

    assert handler.status == 200
    assert calls == [
        {"target_user_id": batch_owner, "actor_id": admin_user}
    ]
