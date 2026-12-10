from api._lib import auth


class _User:
    id = "user-id"


class _UserResponse:
    user = _User()


class _Auth:
    def get_user(self, token: str):
        return _UserResponse()


class _Query:
    def __init__(self, role: str):
        self.role = role

    def select(self, *args):
        return self

    def eq(self, *args):
        return self

    def limit(self, *args):
        return self

    def execute(self):
        return type("Response", (), {"data": [{"role": self.role}]})()


class _Client:
    auth = _Auth()

    def __init__(self, role: str):
        self.role = role

    def table(self, *args):
        return _Query(self.role)


def test_requires_bearer_token(monkeypatch):
    monkeypatch.setattr(auth, "get_supabase_admin", lambda: _Client("admin"))
    allowed, reason = auth.require_admin({})
    assert allowed is False
    assert reason == "Missing bearer token"


def test_allows_admin_role(monkeypatch):
    monkeypatch.setattr(auth, "get_supabase_admin", lambda: _Client("admin"))
    allowed, reason = auth.require_admin({"Authorization": "Bearer good"})
    assert allowed is True
    assert reason is None


def test_blocks_non_admin_role(monkeypatch):
    monkeypatch.setattr(auth, "get_supabase_admin", lambda: _Client("customer"))
    allowed, reason = auth.require_admin({"Authorization": "Bearer good"})
    assert allowed is False
    assert reason == "Admin access required"


def test_requires_user_bearer_token(monkeypatch):
    monkeypatch.setattr(auth, "get_supabase_admin", lambda: _Client("customer"))
    user_id, reason = auth.require_user({})
    assert user_id is None
    assert reason == "Missing bearer token"


def test_returns_authenticated_user_id(monkeypatch):
    monkeypatch.setattr(auth, "get_supabase_admin", lambda: _Client("customer"))
    user_id, reason = auth.require_user({"Authorization": "Bearer good"})
    assert user_id == "user-id"
    assert reason is None


def test_server_configuration_error_is_distinct(monkeypatch):
    def missing_config():
        raise RuntimeError("missing server env")

    monkeypatch.setattr(auth, "get_supabase_admin", missing_config)

    user_id, reason = auth.require_user(
        {"Authorization": "Bearer good"}
    )
    assert user_id is None
    assert reason == "Server configuration error"
    assert auth.auth_error_status(reason) == 503
