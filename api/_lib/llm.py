"""Gemini adapter."""

from functools import lru_cache
import json
import os
from pathlib import Path
import time
from typing import Any

from google import genai
from google.genai import types


MAX_RETRIES = 3
RETRY_DELAYS_SECONDS = (1, 2, 4)


def _load_local_env() -> None:
    """Load server-only values from the repository's .env.local when present."""
    env_path = Path(__file__).resolve().parents[2] / ".env.local"
    if not env_path.is_file():
        return
    for raw_line in env_path.read_text(encoding="utf-8").splitlines():
        line = raw_line.strip()
        if not line or line.startswith("#") or "=" not in line:
            continue
        key, value = line.split("=", 1)
        key = key.strip()
        if key and key not in os.environ:
            os.environ[key] = value.strip().strip('"').strip("'")


@lru_cache(maxsize=1)
def get_gemini_client() -> genai.Client:
    _load_local_env()
    api_key = os.environ.get("GEMINI_API_KEY")
    if not api_key:
        raise RuntimeError("Missing required server environment variable: GEMINI_API_KEY")
    return genai.Client(
        api_key=api_key,
        http_options=types.HttpOptions(timeout=120_000),
    )


def is_retryable_error(error: Exception) -> bool:
    """Return whether a Gemini error is a transient 429 or 5xx response."""
    status = getattr(error, "status_code", None)
    if status is None:
        status = getattr(error, "status", None)
    if status is None:
        status = getattr(error, "code", None)
    if status is None:
        response = getattr(error, "response", None)
        status = getattr(response, "status_code", None)

    try:
        status_code = int(status)
    except (TypeError, ValueError):
        return False
    return status_code == 429 or 500 <= status_code < 600


def generate_json(prompt: str, schema: dict[str, Any]) -> dict[str, Any]:
    """Generate structured JSON using the configured Gemini model."""
    _load_local_env()
    model = os.environ.get("GEMINI_MODEL")
    if not model:
        raise RuntimeError("Missing required server environment variable: GEMINI_MODEL")

    last_error = None
    for attempt in range(MAX_RETRIES + 1):
        try:
            response = get_gemini_client().models.generate_content(
                model=model,
                contents=prompt,
                config=types.GenerateContentConfig(
                    response_mime_type="application/json",
                    response_schema=schema,
                    max_output_tokens=65536,
                ),
            )
            parsed = json.loads(response.text)
            if not isinstance(parsed, dict):
                raise RuntimeError("Gemini returned a JSON value that is not an object")
            return parsed
        except Exception as error:
            if not is_retryable_error(error) or attempt == MAX_RETRIES:
                raise
            last_error = error
            time.sleep(RETRY_DELAYS_SECONDS[attempt])

    raise RuntimeError("Gemini retry loop ended unexpectedly") from last_error
