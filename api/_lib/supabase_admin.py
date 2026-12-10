"""Lazy server-only Supabase admin client."""

from functools import lru_cache
import os

import httpx
from supabase import create_client
from supabase.lib.client_options import SyncClientOptions


@lru_cache(maxsize=1)
def get_supabase_admin():
    url = os.environ.get("SUPABASE_URL")
    service_role_key = os.environ.get("SUPABASE_SERVICE_ROLE_KEY")
    if not url or not service_role_key:
        raise RuntimeError(
            "Missing required server environment variables: "
            "SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY"
        )
    options = SyncClientOptions(
        postgrest_client_timeout=30,
        postgrest_client_retry=True,
        storage_client_timeout=30,
        function_client_timeout=5,
        httpx_client=httpx.Client(timeout=30),
    )
    return create_client(url, service_role_key, options=options)
