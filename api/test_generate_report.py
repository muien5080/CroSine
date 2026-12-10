import importlib.util
from decimal import Decimal
from pathlib import Path

import pytest

from api._lib import report


ROOT = Path(__file__).resolve().parent
SPEC = importlib.util.spec_from_file_location(
    "generate_report_endpoint",
    ROOT / "generate-report.py",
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
        table = getattr(self.client, self.table)
        rows = list(table.values()) if isinstance(table, dict) else list(table)
        if self.action == "select":
            return _Response(
                [
                    dict(row)
                    for row in rows
                    if all(
                        row.get(key) == value
                        for key, value in self.filters.items()
                    )
                ]
            )
        if self.action == "update":
            matches = [
                row
                for row in rows
                if all(
                    row.get(key) == value
                    for key, value in self.filters.items()
                )
            ]
            for row in matches:
                row.update(self.values)
            return _Response([dict(row) for row in matches])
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


class _Storage:
    def __init__(self):
        self.uploaded = {}
        self.signed = []

    def from_(self, _bucket):
        return self

    def upload(self, path, content, _options):
        self.uploaded[path] = content
        return {"path": path}

    def create_signed_url(self, path, expires_in, options):
        self.signed.append((path, expires_in, options))
        return {"signedURL": f"https://signed.example/{path}"}


class _Client:
    def __init__(self, *, owner="user", audit_results=None):
        self.batches = {
            "batch": {
                "id": "batch",
                "user_id": owner,
                "totals": {
                    "billed": "36797.50",
                    "expected": "31221.80",
                    "overbilled": "5186.00",
                },
                "created_at": "2026-10-31T12:00:00Z",
            }
        }
        self.profiles = {
            "user": {
                "id": "user",
                "company_name": "Northwind Shippers",
            }
        }
        self.documents = [
            {
                "id": "document-a",
                "batch_id": "batch",
                "user_id": "user",
                "doc_type": "invoice",
                "file_name": "invoice-a.pdf",
                "vendor_name": "Cedar Ridge Freight",
                "invoice_number": "CRF-40812",
            },
            {
                "id": "document-b",
                "batch_id": "batch",
                "user_id": "user",
                "doc_type": "invoice",
                "file_name": "invoice-b.pdf",
                "vendor_name": "Harborline Transport",
                "invoice_number": "HLT-22904",
            },
        ]
        self.line_items = [
            {
                "id": "line-a",
                "batch_id": "batch",
                "user_id": "user",
                "document_id": "document-a",
                "charge_type": "Linehaul",
                "description": "Linehaul",
                "line_total": "1730.00",
            },
            {
                "id": "line-b",
                "batch_id": "batch",
                "user_id": "user",
                "document_id": "document-b",
                "charge_type": "Fuel surcharge",
                "description": "Fuel surcharge",
                "line_total": "240.00",
            },
        ]
        self.audit_results = audit_results or []
        self.storage = _Storage()

    def table(self, name):
        return _Table(self, name)


def test_zero_flag_pdf_is_generated_and_stored():
    client = _Client()

    result = ENDPOINT.generate_report(client, "batch", "user", "pdf")

    pdf = client.storage.uploaded["user/batch/report.pdf"]
    assert pdf.startswith(b"%PDF")
    assert pdf.count(b"/Type /Page\n") == 1
    assert client.batches["batch"]["report_pdf_path"] == "user/batch/report.pdf"
    assert result["signed_url"] == "https://signed.example/user/batch/report.pdf"
    assert client.storage.signed[0][1] == 60


def test_csv_is_utf8_bom_and_approved_lines_are_excluded():
    client = _Client(
        audit_results=[
            {
                "id": "result-a",
                "batch_id": "batch",
                "user_id": "user",
                "line_item_id": "line-a",
                "status": "flagged",
                "reason_code": "RATE_OVERCHARGE",
                "expected_amount": "1420.00",
                "billed_amount": "1730.00",
                "difference": "310.00",
                "explanation": "Overcharge",
                "reviewer_decision": "approved",
            }
        ]
    )

    ENDPOINT.generate_report(client, "batch", "user", "csv")

    csv = client.storage.uploaded["user/batch/flagged-lines.csv"]
    assert csv.startswith(b"\xef\xbb\xbf")
    assert csv.decode("utf-8-sig").count("\n") == 1


def test_dispute_message_is_grouped_by_carrier():
    client = _Client(
        audit_results=[
            {
                "id": "result-a",
                "batch_id": "batch",
                "user_id": "user",
                "line_item_id": "line-a",
                "status": "flagged",
                "reason_code": "RATE_OVERCHARGE",
                "expected_amount": "1420.00",
                "billed_amount": "1730.00",
                "difference": "310.00",
                "explanation": "Overcharge",
                "reviewer_decision": "none",
            },
            {
                "id": "result-b",
                "batch_id": "batch",
                "user_id": "user",
                "line_item_id": "line-b",
                "status": "flagged",
                "reason_code": "FUEL_SURCHARGE_MISMATCH",
                "expected_amount": "200.00",
                "billed_amount": "240.00",
                "difference": "40.00",
                "explanation": "Fuel mismatch",
                "reviewer_decision": "none",
            },
        ]
    )

    message = ENDPOINT.generate_report(client, "batch", "user", "dispute")

    assert "Subject: Freight invoice dispute — Cedar Ridge Freight" in message
    assert "Subject: Freight invoice dispute — Harborline Transport" in message
    assert "Invoice CRF-40812" in message
    assert "Invoice HLT-22904" in message


def test_batch_ownership_is_verified():
    client = _Client(owner="another-user")

    with pytest.raises(ENDPOINT.ReportError) as error:
        ENDPOINT.generate_report(client, "batch", "user", "pdf")

    assert error.value.status == 403


def test_sample_summary_matches_screen_totals():
    summary = report.build_summary(
        billed=Decimal("36797.50"),
        expected=Decimal("31221.80"),
        overbilled=Decimal("5186.00"),
        flagged_count=11,
        needs_review_count=3,
    )

    assert "$36,797.50" in summary
    assert "$31,221.80" in summary
    assert "$5,186.00" in summary
    assert "11 flagged lines" in summary
    assert "3 lines need a human check" in summary


def test_pdf_path_support(tmp_path):
    output = tmp_path / "audit-report.pdf"

    report.create_audit_pdf_report(
        output,
        company_name="Northwind Shippers",
        report_date="October 2026",
        billed=Decimal("36797.50"),
        expected=Decimal("31221.80"),
        overbilled=Decimal("5186.00"),
        flagged_count=11,
        needs_review_count=3,
        summary="Sample summary",
        lines=[],
        needs_review_lines=[],
    )

    assert output.read_bytes().startswith(b"%PDF")
