import importlib.util
import io
import json
from pathlib import Path

import pandas as pd


ROOT = Path(__file__).resolve().parent
SPEC = importlib.util.spec_from_file_location(
    "process_document_endpoint",
    ROOT / "process-document.py",
)
ENDPOINT = importlib.util.module_from_spec(SPEC)
assert SPEC.loader is not None
SPEC.loader.exec_module(ENDPOINT)


class _Response:
    def __init__(self, data):
        self.data = data


class _Query:
    def __init__(self, client, action):
        self.client = client
        self.action = action
        self.filters = {}
        self.values = None

    def select(self, _fields):
        return self

    def update(self, values):
        self.values = values
        return self

    def eq(self, field, value):
        self.filters[field] = value
        return self

    def limit(self, _count):
        return self

    def execute(self):
        row = self.client.documents["document"]
        if self.action == "select":
            if all(row.get(key) == value for key, value in self.filters.items()):
                return _Response([dict(row)])
            return _Response([])

        if all(row.get(key) == value for key, value in self.filters.items()):
            row.update(self.values)
            return _Response([dict(row)])
        return _Response([])


class _Table:
    def __init__(self, client):
        self.client = client

    def select(self, fields):
        query = _Query(self.client, "select")
        query.select(fields)
        return query

    def update(self, values):
        query = _Query(self.client, "update")
        query.update(values)
        return query


class _Storage:
    def __init__(self, file_bytes):
        self.file_bytes = file_bytes
        self.download_count = 0

    def from_(self, _bucket):
        return self

    def download(self, _path):
        self.download_count += 1
        return self.file_bytes


class _Client:
    def __init__(self, file_bytes):
        self.documents = {
            "document": {
                "id": "document-id",
                "user_id": "user-id",
                "batch_id": "batch-id",
                "storage_path": "user-id/batch-id/file.csv",
                "status": "uploaded",
                "parsed_text": None,
            }
        }
        self.storage = _Storage(file_bytes)

    def table(self, _name):
        return _Table(self)


class _Handler:
    def __init__(self, document_id):
        body = json.dumps({"document_id": document_id}).encode("utf-8")
        self.headers = {
            "Authorization": "Bearer good",
            "Content-Length": str(len(body)),
        }
        self.rfile = io.BytesIO(body)
        self.wfile = io.BytesIO()
        self.status = None

    def send_response(self, status):
        self.status = status

    def send_header(self, _name, _value):
        return

    def end_headers(self):
        return


def test_csv_processes_once_and_second_call_is_idempotent(tmp_path):
    csv_path = tmp_path / "input.csv"
    csv_path.write_text("item,amount\ninvoice,42\n", encoding="utf-8")
    client = _Client(csv_path.read_bytes())

    assert ENDPOINT.process_document(
        client,
        "document-id",
        client.documents["document"],
    ) is False
    assert client.documents["document"]["status"] == "read"
    assert "invoice\t42" in client.documents["document"]["parsed_text"]

    assert ENDPOINT.process_document(
        client,
        "document-id",
        client.documents["document"],
    ) is True
    assert client.storage.download_count == 1


def test_xlsx_rows_are_converted_to_text(tmp_path):
    xlsx_path = tmp_path / "input.xlsx"
    pd.DataFrame({"item": ["invoice"], "amount": [42]}).to_excel(
        xlsx_path,
        index=False,
    )
    client = _Client(xlsx_path.read_bytes())
    client.documents["document"]["storage_path"] = (
        "user-id/batch-id/file.xlsx"
    )

    ENDPOINT.process_document(
        client,
        "document-id",
        client.documents["document"],
    )

    parsed_text = client.documents["document"]["parsed_text"]
    assert "=== Sheet: Sheet1 ===" in parsed_text
    assert "invoice\t42" in parsed_text


def test_corrupted_pdf_is_not_saved(monkeypatch, tmp_path):
    corrupted = tmp_path / "corrupted.pdf"
    corrupted.write_bytes(b"not a pdf")
    client = _Client(corrupted.read_bytes())
    client.documents["document"]["storage_path"] = (
        "user-id/batch-id/file.pdf"
    )

    def fail_parse(_file):
        raise RuntimeError("Unreadable PDF")

    monkeypatch.setattr(ENDPOINT, "parse_document", fail_parse)

    try:
        ENDPOINT.process_document(
            client,
            "document-id",
            client.documents["document"],
        )
    except RuntimeError as error:
        assert str(error) == "Unreadable PDF"
    else:
        raise AssertionError("Corrupted PDF should fail")

    assert client.documents["document"]["status"] == "reading"
    assert client.documents["document"]["parsed_text"] is None


def test_temporary_error_is_retried_once():
    class TemporaryError(Exception):
        status = 503

    calls = 0

    def operation():
        nonlocal calls
        calls += 1
        if calls == 1:
            raise TemporaryError("temporary")
        return "ok"

    assert ENDPOINT._run_with_retry(operation) == "ok"
    assert calls == 2


def test_corrupted_file_marks_document_failed(monkeypatch):
    document_id = "11111111-1111-1111-1111-111111111111"
    client = _Client(b"not a pdf")
    client.documents["document"]["id"] = document_id
    client.documents["document"]["storage_path"] = (
        "user-id/batch-id/file.pdf"
    )
    fake_handler = _Handler(document_id)

    monkeypatch.setattr(
        ENDPOINT,
        "require_user",
        lambda _headers: ("user-id", None),
    )
    monkeypatch.setattr(ENDPOINT, "get_supabase_admin", lambda: client)

    def fail_process(_client, _document_id, _document):
        raise RuntimeError("Unreadable PDF")

    monkeypatch.setattr(ENDPOINT, "process_document", fail_process)

    ENDPOINT.handler.do_POST(fake_handler)

    assert fake_handler.status == 500
    assert client.documents["document"]["status"] == "failed"
    assert client.documents["document"]["error_message"] == "Unreadable PDF"
    assert json.loads(fake_handler.wfile.getvalue())["error"] == "Unreadable PDF"


def test_process_handler_calls_extraction_after_read(monkeypatch):
    document_id = "11111111-1111-1111-1111-111111111111"
    client = _Client(b"not used")
    client.documents["document"]["id"] = document_id
    client.documents["document"]["doc_type"] = "invoice"
    fake_handler = _Handler(document_id)
    calls = []

    monkeypatch.setattr(
        ENDPOINT,
        "require_user",
        lambda _headers: ("user-id", None),
    )
    monkeypatch.setattr(ENDPOINT, "get_supabase_admin", lambda: client)
    monkeypatch.setattr(
        ENDPOINT,
        "process_document",
        lambda _client, _document_id, document: (
            document.update({"status": "read", "parsed_text": "source"})
            or False
        ),
    )

    class ExtractionModule:
        @staticmethod
        def extract_document(_client, _document_id, document):
            calls.append(document["parsed_text"])
            return True

    monkeypatch.setattr(
        ENDPOINT,
        "_extract_document_module",
        lambda: ExtractionModule(),
    )

    ENDPOINT.handler.do_POST(fake_handler)

    assert fake_handler.status == 200
    assert calls == ["source"]
    assert json.loads(fake_handler.wfile.getvalue())["extracted"] is True


def test_openparser_job_reference_is_polled(monkeypatch):
    from api._lib import ocr

    class Jobs:
        def result(self, job_id, *, format):
            assert job_id == "opj_123"
            assert format == "openparser@1"
            return {"text": "page 1", "pages": [{"number": 1}], "elements": []}

    class Client:
        parse = type(
            "Parse",
            (),
            {
                "sync": lambda _self, _request, file: {
                    "id": "opj_123",
                    "operation": "parse",
                    "status": "queued",
                }
            },
        )()
        jobs = Jobs()

        def wait_for_job(self, job_id, **_kwargs):
            assert job_id == "opj_123"
            return {"status": "succeeded"}

    monkeypatch.setattr(ocr, "get_openparser_client", lambda: Client())
    parsed = ocr.parse_document("document.pdf")

    assert parsed["text"] == "page 1"
    assert parsed["pages"][0]["number"] == 1


def test_openparser_timeout_is_temporary():
    from openparser import OpenParserTimeoutError

    assert ENDPOINT.is_temporary_error(OpenParserTimeoutError()) is True
