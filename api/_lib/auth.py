"""Server-side authentication and admin authorization helpers."""

from collections.abc import Mapping

from api._lib.supabase_admin import get_supabase_admin


def auth_error_status(error: str | None) -> int:
    """Map authentication errors to safe HTTP statuses."""
    if error == "Missing bearer token":
        return 401
    if error in {
        "Server configuration error",
        "Admin role check failed",
    }:
        return 503
    return 403


def require_user(headers: Mapping[str, str]) -> tuple[str | None, str | None]:
    """Verify the bearer token and return the authenticated user id."""
    authorization = headers.get("Authorization", "")
    if not authorization.startswith("Bearer "):
        return None, "Missing bearer token"

    token = authorization.removeprefix("Bearer ").strip()
    if not token:
        return None, "Missing bearer token"

    try:
        client = get_supabase_admin()
    except RuntimeError:
        return None, "Server configuration error"

    try:
        user = client.auth.get_user(token).user
    except Exception:
        return None, "Invalid or expired access token"

    return user.id, None


def require_admin(headers: Mapping[str, str]) -> tuple[bool, str | None]:
    """Verify the bearer token and require a database-backed admin role."""
    authorization = headers.get("Authorization", "")
    if not authorization.startswith("Bearer "):
        return False, "Missing bearer token"

    token = authorization.removeprefix("Bearer ").strip()
    if not token:
        return False, "Missing bearer token"

    try:
        client = get_supabase_admin()
    except RuntimeError:
        return False, "Server configuration error"

    try:
        user_response = client.auth.get_user(token)
        user = user_response.user
    except Exception:
        return False, "Invalid or expired access token"

    try:
        profile_response = (
            client.table("profiles")
            .select("role")
            .eq("id", user.id)
            .limit(1)
            .execute()
        )
    except Exception:
        return False, "Admin role check failed"

    if not profile_response.data or profile_response.data[0].get("role") != "admin":
        return False, "Admin access required"

    return True, None
