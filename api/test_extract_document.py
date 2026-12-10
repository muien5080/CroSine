import importlib.util
import json
from pathlib import Path

import pytest


ROOT = Path(__file__).resolve().parent
SPEC = importlib.util.spec_from_file_location(
    "extract_document_endpoint",
    ROOT / "extract-document.py",
)
ENDPOINT = importlib.util.module_from_spec(SPEC)
assert SPEC.loader is not None
SPEC.loader.exec_module(ENDPOINT)


class _Response:
    def __init__(self, data):
        self.data = data


class _Query:
    def __init__(self, client, table, action):
        self.client = client
        self.table = table
        self.action = action
        self.filters = {}
        self.values = None
        self.rows = None

    def select(self, _fields):
        return self

    def update(self, values):
        self.values = values
        return self

    def insert(self, rows):
        self.rows = rows
        return self

    def delete(self):
        return self

    def eq(self, field, value):
        self.filters[field] = value
        return self

    def limit(self, _count):
        return self

    def execute(self):
        table = getattr(self.client, self.table)
        if self.action == "select":
            if isinstance(table, dict):
                rows = list(table.values())
            else:
                rows = list(table)
            matches = [
                row
                for row in rows
                if all(row.get(key) == value for key, value in self.filters.items())
            ]
            return _Response([dict(row) for row in matches])

        if self.action == "update":
            matches = [
                row
                for row in table.values()
                if all(
                    row.get(key) == value
                    for key, value in self.filters.items()
                )
            ]
            for row in matches:
                row.update(self.values)
            return _Response([dict(row) for row in matches])

        if self.action == "delete":
            retained = [
                row
                for row in table
                if not all(
                    row.get(key) == value
                    for key, value in self.filters.items()
                )
            ]
            table[:] = retained
            return _Response([])

        if self.action == "insert":
            rows = self.rows if isinstance(self.rows, list) else [self.rows]
            table.extend(dict(row) for row in rows)
            return _Response([dict(row) for row in rows])

        raise AssertionError(f"Unsupported action: {self.action}")


class _Table:
    def __init__(self, client, name):
        self.client = client
        self.name = name

    def select(self, fields):
        query = _Query(self.client, self.name, "select")
        query.select(fields)
        return query

    def update(self, values):
        query = _Query(self.client, self.name, "update")
        query.update(values)
        return query

    def insert(self, rows):
        query = _Query(self.client, self.name, "insert")
        query.insert(rows)
        return query

    def delete(self):
        return _Query(self.client, self.name, "delete")


class _Client:
    def __init__(self):
        self.documents = {
            "document": {
                "id": "document",
                "user_id": "user",
                "batch_id": "batch",
                "doc_type": "invoice",
                "status": "read",
                "parsed_text": "source",
                "extraction_retry_required": False,
                "extraction_completed_at": None,
            }
        }
        self.batches = {"batch": {"id": "batch", "status": "reading"}}
        self.line_items = []
        self.contract_terms = []
        self.activity_log = []

    def table(self, name):
        return _Table(self, name)


def _document(client, doc_type="invoice"):
    document = dict(client.documents["document"])
    document["doc_type"] = doc_type
    return document


def test_fake_invoice_is_saved_and_math_check_passes(monkeypatch):
    client = _Client()
    monkeypatch.delenv("GEMINI_TIER", raising=False)
    monkeypatch.setattr(
        ENDPOINT,
        "generate_json",
        lambda _prompt, _schema: {
            "vendor": "Acme Freight",
            "invoice_number": "INV-42",
            "invoice_date": "2026-01-05",
            "currency": "USD",
            "subtotal": 10.10,
            "taxes_and_fees": 1.00,
            "total": 11.10,
            "line_items": [
                {
                    "reference_or_load_number": "LOAD-7",
                    "charge_type": "Fuel Adj",
                    "description": "Fuel adjustment",
                    "quantity": 1,
                    "unit": "load",
                    "unit_price": 10.10,
                    "line_total": 10.10,
                    "page_number": 1,
                    "confidence": 0.99,
                }
            ],
        },
    )
    monkeypatch.setattr(ENDPOINT, "call_rules_step", lambda _client, _batch: None)

    assert ENDPOINT.extract_document(
        client,
        "document",
        _document(client),
    ) is True

    saved = client.documents["document"]
    assert saved["vendor_name"] == "Acme Freight"
    assert saved["math_check_passed"] is True
    assert saved["extraction_retry_required"] is False
    assert client.line_items[0]["charge_type"] == "fuel"
    assert client.line_items[0]["confidence"] == 0.99
    assert client.batches["batch"]["status"] == "checking"


def test_contract_terms_are_saved(monkeypatch):
    client = _Client()
    monkeypatch.delenv("GEMINI_TIER", raising=False)
    monkeypatch.setattr(
        ENDPOINT,
        "generate_json",
        lambda _prompt, _schema: {
            "contract_terms": [
                {
                    "item_key": "DETENTION",
                    "description": "Detention",
                    "unit": "hour",
                    "unit_price": 75,
                    "effective_from": "2026-01-01",
                    "effective_to": "2026-12-31",
                    "fuel_surcharge_rule": {
                        "rule": "DOE fuel index",
                        "percentage": 20,
                        "basis": "linehaul",
                    },
                    "free_detention_hours": 2,
                }
            ]
        },
    )
    monkeypatch.setattr(ENDPOINT, "call_rules_step", lambda _client, _batch: None)

    assert ENDPOINT.extract_document(
        client,
        "document",
        _document(client, "contract"),
    ) is True

    term = client.contract_terms[0]
    assert term["item_key"] == "DETENTION"
    assert term["fuel_rule_json"]["percentage"] == 20
    assert term["free_detention_hours"] == 2


def test_long_invoice_prompt_keeps_every_line():
    source = "\n".join(f"Line {index}: LOAD-{index} 1 load 10.00" for index in range(1, 4001))
    prompt = ENDPOINT.build_prompt(source, "invoice")

    assert source in prompt
    assert "Never calculate" in prompt
    assert "Return null" in prompt


def test_retryable_failure_keeps_document_read_with_retry_flag(monkeypatch):
    client = _Client()

    class RateLimited(Exception):
        status = 429

    monkeypatch.delenv("GEMINI_TIER", raising=False)
    monkeypatch.setattr(
        ENDPOINT,
        "generate_json",
        lambda _prompt, _schema: (_ for _ in ()).throw(RateLimited()),
    )

    assert ENDPOINT.extract_document(
        client,
        "document",
        _document(client),
    ) is False
    assert client.documents["document"]["status"] == "read"
    assert client.documents["document"]["extraction_retry_required"] is True


def test_deliberate_math_error_is_not_passed(monkeypatch):
    client = _Client()
    monkeypatch.delenv("GEMINI_TIER", raising=False)
    monkeypatch.setattr(
        ENDPOINT,
        "generate_json",
        lambda _prompt, _schema: {
            "vendor": None,
            "invoice_number": None,
            "invoice_date": None,
            "currency": None,
            "subtotal": 20.00,
            "taxes_and_fees": 1.00,
            "total": 21.00,
            "line_items": [
                {
                    "reference_or_load_number": None,
                    "charge_type": "linehaul",
                    "description": None,
                    "quantity": None,
                    "unit": None,
                    "unit_price": None,
                    "line_total": 10.00,
                    "page_number": None,
                    "confidence": 0.5,
                }
            ],
        },
    )
    monkeypatch.setattr(ENDPOINT, "call_rules_step", lambda _client, _batch: None)

    ENDPOINT.extract_document(client, "document", _document(client))

    assert client.documents["document"]["math_check_passed"] is False


def test_llm_retries_429_with_exponential_backoff(monkeypatch):
    from api._lib import llm

    class RateLimited(Exception):
        status = 429

    class Response:
        text = '{"ok": true}'

    class Models:
        def __init__(self):
            self.calls = 0

        def generate_content(self, **_kwargs):
            self.calls += 1
            if self.calls < 4:
                raise RateLimited()
            return Response()

    class Client:
        def __init__(self):
            self.models = Models()

    client = Client()
    sleeps = []
    monkeypatch.setenv("GEMINI_MODEL", "gemini-test")
    monkeypatch.setattr(llm, "get_gemini_client", lambda: client)
    monkeypatch.setattr(llm.time, "sleep", sleeps.append)

    assert llm.generate_json("prompt", {"type": "OBJECT"}) == {"ok": True}
    assert client.models.calls == 4
    assert sleeps == [1, 2, 4]


def test_free_tier_logs_admin_activity_warning(monkeypatch):
    client = _Client()
    monkeypatch.setenv("GEMINI_TIER", "free")
    monkeypatch.setattr(
        ENDPOINT,
        "generate_json",
        lambda _prompt, _schema: {
            "vendor": None,
            "invoice_number": None,
            "invoice_date": None,
            "currency": None,
            "subtotal": None,
            "taxes_and_fees": None,
            "total": None,
            "line_items": [],
        },
    )
    monkeypatch.setattr(ENDPOINT, "call_rules_step", lambda _client, _batch: None)

    ENDPOINT.extract_document(client, "document", _document(client))

    assert client.activity_log[0]["action"] == "gemini_free_tier_warning"
    assert "free Gemini tier" in client.activity_log[0]["details_json"]["warning"]
