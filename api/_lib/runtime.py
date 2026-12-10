"""Shared retry helper for transient serverless operations."""

from collections.abc import Callable
import time
from typing import Any

from api._lib.ocr import is_temporary_error


def run_with_retry(
    operation: Callable[[], Any],
    *,
    attempts: int = 2,
) -> Any:
    """Retry a transient operation once with a short backoff."""
    if attempts < 1:
        raise ValueError("attempts must be at least 1")

    for attempt in range(attempts):
        try:
            return operation()
        except Exception as error:
            if (
                attempt == attempts - 1
                or not is_temporary_error(error)
            ):
                raise
            time.sleep(0.5 * (attempt + 1))

    raise RuntimeError("Retry loop ended unexpectedly")
