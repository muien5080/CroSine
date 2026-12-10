"""OpenParser adapter."""

from functools import lru_cache
import os
from pathlib import Path
from typing import Any

import httpx
import pandas as pd
from openparser import OpenParserClient, hosted_parse_request


@lru_cache(maxsize=1)
def get_openparser_client() -> OpenParserClient:
    api_key = os.environ.get("OPENPARSER_API_KEY")
    if not api_key:
        raise RuntimeError("Missing required server environment variable: OPENPARSER_API_KEY")
    return OpenParserClient(
        api_key=api_key,
        timeout_seconds=300,
        max_retries=0,
    )


def _value(result: Any, key: str) -> Any:
    if isinstance(result, dict):
        return result.get(key)
    return getattr(result, key, None)


def _job_reference(result: Any) -> bool:
    return (
        isinstance(result, dict)
        and bool(_value(result, "id"))
        and _value(result, "operation") is not None
        and _value(result, "status") is not None
    )


def _job_failure_message(job: Any) -> str:
    error = _value(job, "error")
    if isinstance(error, dict):
        message = error.get("message")
        if message:
            return str(message)
    message = _value(error, "message")
    return str(message) if message else "OpenParser job failed"


def parse_document(
    file: Path | str,
    *,
    timeout_seconds: float = 300,
    poll_interval_seconds: float = 2,
) -> dict[str, Any]:
    """Parse a document with PaddleOCR through OpenParser."""
    client = get_openparser_client()
    result = client.parse.sync(
        hosted_parse_request(
            "paddleocr-vl-1.6",
            output_format="openparser@1",
        ),
        file=Path(file),
    )

    if _job_reference(result):
        job_id = str(_value(result, "id"))
        job = client.wait_for_job(
            job_id,
            timeout_seconds=timeout_seconds,
            poll_interval_seconds=poll_interval_seconds,
        )
        status = _value(job, "status")
        if status == "failed" or status == "indeterminate":
            raise RuntimeError(_job_failure_message(job))
        if status != "succeeded":
            raise RuntimeError(f"OpenParser job ended with status {status!r}")
        result = client.jobs.result(job_id, format="openparser@1")

    if not isinstance(result, dict):
        raise RuntimeError("OpenParser returned an unsupported parse result")
    return result


def parse_csv(file: Path | str) -> str:
    """Convert CSV rows to tab-separated text."""
    frame = pd.read_csv(
        file,
        dtype=str,
        keep_default_na=False,
        encoding="utf-8-sig",
    )
    if frame.empty:
        raise RuntimeError("CSV contains no data rows")
    return frame.to_csv(
        sep="\t",
        index=False,
        lineterminator="\n",
    ).strip()


def parse_xlsx(file: Path | str) -> str:
    """Convert XLSX worksheets to tab-separated text."""
    sheets = pd.read_excel(
        file,
        sheet_name=None,
        engine="openpyxl",
        dtype=str,
        keep_default_na=False,
    )
    rendered: list[str] = []
    for sheet_name, frame in sheets.items():
        if frame.empty:
            continue
        rows = frame.to_csv(
            sep="\t",
            index=False,
            lineterminator="\n",
        ).strip()
        if rows:
            rendered.append(f"=== Sheet: {sheet_name} ===\n{rows}")

    if not rendered:
        raise RuntimeError("XLSX contains no data rows")
    return "\n\n".join(rendered)


def is_temporary_error(error: Exception) -> bool:
    """Return whether an API or transport error is safe to retry once."""
    if isinstance(error, (TimeoutError, ConnectionError, httpx.TransportError)):
        return True

    status = getattr(error, "status", None)
    if status is None:
        status = getattr(error, "status_code", None)
    if (
        status == 0
        or status == 429
        or status == 408
        or (isinstance(status, int) and status >= 500)
    ):
        return True

    return getattr(error, "retryable", None) is True
