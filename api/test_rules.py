from decimal import Decimal

from api._lib import rules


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
            rows = list(table.values()) if isinstance(table, dict) else list(table)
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
            table[:] = [
                row
                for row in table
                if not all(
                    row.get(key) == value
                    for key, value in self.filters.items()
                )
            ]
            return _Response([])

        rows = self.rows if isinstance(self.rows, list) else [self.rows]
        table.extend(dict(row) for row in rows)
        return _Response([dict(row) for row in rows])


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
        self.batches = {
            "batch": {
                "id": "batch",
                "user_id": "user",
                "status": "checking",
                "custom_instructions": None,
            }
        }
        self.profiles = {
            "user": {
                "id": "user",
                "tolerance_dollars": 15,
            }
        }
        self.contract_terms = [
            {
                "batch_id": "batch",
                "item_key": "linehaul",
                "description": "Linehaul",
                "unit_price": 100,
                "effective_from": None,
                "effective_to": None,
                "fuel_rule_json": None,
                "free_detention_hours": None,
            },
            {
                "batch_id": "batch",
                "item_key": "fuel",
                "description": "Fuel surcharge",
                "unit_price": None,
                "effective_from": None,
                "effective_to": None,
                "fuel_rule_json": {"percentage": 14, "basis": "linehaul"},
                "free_detention_hours": None,
            },
        ]
        self.line_items = [
            {
                "id": "linehaul",
                "batch_id": "batch",
                "user_id": "user",
                "document_id": "document",
                "charge_type": "linehaul",
                "description": "Linehaul",
                "reference_number": "LOAD-1",
                "quantity": 1,
                "unit_price": 100,
                "line_total": 100,
                "confidence": 0.99,
            },
            {
                "id": "fuel",
                "batch_id": "batch",
                "user_id": "user",
                "document_id": "document",
                "charge_type": "fuel",
                "description": "Fuel surcharge",
                "reference_number": "LOAD-1",
                "quantity": 1,
                "unit_price": 14,
                "line_total": 14,
                "confidence": 0.99,
            },
        ]
        self.documents = {
            "document": {
                "id": "document",
                "batch_id": "batch",
                "user_id": "user",
                "doc_type": "invoice",
                "vendor_name": "Acme",
                "invoice_number": "INV-1",
                "invoice_date": "2026-01-05",
                "math_check_passed": True,
            }
        }
        self.audit_results = []

    def table(self, name):
        return _Table(self, name)


def _document(**overrides):
    document = {
        "id": "doc",
        "batch_id": "batch",
        "user_id": "user",
        "doc_type": "invoice",
        "vendor_name": "Acme",
        "invoice_number": "INV-1",
        "invoice_date": "2026-01-05",
        "math_check_passed": True,
    }
    document.update(overrides)
    return document


def _line(**overrides):
    line = {
        "id": "line",
        "batch_id": "batch",
        "user_id": "user",
        "document_id": "doc",
        "charge_type": "linehaul",
        "description": "Linehaul",
        "reference_number": "LOAD-1",
        "quantity": 1,
        "unit_price": 100,
        "line_total": 100,
        "confidence": 0.99,
    }
    line.update(overrides)
    return line


def _term(**overrides):
    term = {
        "item_key": "linehaul",
        "description": "Linehaul",
        "unit_price": 100,
        "effective_from": None,
        "effective_to": None,
        "fuel_rule_json": None,
        "free_detention_hours": None,
    }
    term.update(overrides)
    return term


def _evaluate(
    line,
    *,
    terms=None,
    document=None,
    lines=None,
    profile=None,
    batch=None,
    documents=None,
    all_lines=None,
):
    line = _line(**line)
    document = document or _document()
    terms = terms if terms is not None else [_term()]
    lines = lines if lines is not None else [line]
    profile = profile or {"tolerance_dollars": 0}
    batch = batch or {"custom_instructions": None}
    documents = documents if documents is not None else [document]
    all_lines = all_lines if all_lines is not None else lines
    evaluated = rules.evaluate_batch(
        batch,
        profile,
        documents,
        terms,
        lines,
        all_lines,
    )
    return next(
        row
        for row in evaluated["audit_results"]
        if row["line_item_id"] == line["id"]
    )


def test_duplicate_invoice_across_batches():
    current = _line(id="current", batch_id="batch-2", document_id="doc-2")
    other = _line(id="other", batch_id="batch-1", document_id="doc-1")
    documents = [
        _document(id="doc-1", batch_id="batch-1"),
        _document(id="doc-2", batch_id="batch-2"),
    ]

    result = _evaluate(
        current,
        lines=[current],
        documents=documents,
        all_lines=[current, other],
    )

    assert result["status"] == "flagged"
    assert result["reason_code"] == "DUPLICATE_INVOICE"


def test_duplicate_invoice_number_takes_precedence_over_math():
    current = _line()
    other = _line(id="other", document_id="doc-2")
    documents = [
        _document(),
        _document(id="doc-2", invoice_number="INV-1", math_check_passed=False),
    ]

    result = _evaluate(
        current,
        lines=[current],
        documents=documents,
        all_lines=[current, other],
    )

    assert result["reason_code"] == "DUPLICATE_INVOICE"


def test_math_mismatch_rule():
    result = _evaluate(
        _line(),
        document=_document(math_check_passed=False),
    )

    assert result["status"] == "flagged"
    assert result["reason_code"] == "MATH_MISMATCH"


def test_price_above_contract_rule():
    result = _evaluate(
        _line(unit_price=120, line_total=120),
        terms=[_term(unit_price=100)],
    )

    assert result["status"] == "flagged"
    assert result["reason_code"] == "PRICE_ABOVE_CONTRACT"
    assert result["expected_amount"] == Decimal("100")
    assert result["difference"] == Decimal("20")


def test_price_above_contract_is_flagged_even_when_total_matches():
    result = _evaluate(
        _line(unit_price=120, line_total=100),
        terms=[_term(unit_price=100)],
    )

    assert result["status"] == "flagged"
    assert result["reason_code"] == "PRICE_ABOVE_CONTRACT"
    assert result["difference"] == Decimal("0")


def test_fuel_surcharge_mismatch_rule():
    fuel = _line(
        id="fuel",
        charge_type="fuel adj",
        description="Adjustment",
        unit_price=12,
        line_total=12,
    )
    base = _line(
        id="base",
        charge_type="linehaul",
        description="Linehaul",
        unit_price=100,
        line_total=100,
    )
    terms = [
        _term(),
        _term(
            item_key="fuel",
            description="Fuel surcharge",
            unit_price=None,
            fuel_rule_json={"percentage": 10, "basis": "linehaul"},
        ),
    ]

    result = _evaluate(
        fuel,
        terms=terms,
        lines=[base, fuel],
    )

    assert result["status"] == "flagged"
    assert result["reason_code"] == "FUEL_SURCHARGE_MISMATCH"
    assert result["expected_amount"] == Decimal("10")


def test_unapproved_extra_charge_rule():
    result = _evaluate(
        _line(charge_type="lumper", description="Lumper fee"),
        terms=[_term()],
    )

    assert result["status"] == "flagged"
    assert result["reason_code"] == "UNAPPROVED_EXTRA_CHARGE"


def test_extra_charge_without_evidence_needs_review():
    result = _evaluate(
        _line(charge_type="layover", description="Layover"),
        terms=[],
    )

    assert result["status"] == "needs_review"
    assert result["reason_code"] == "UNAPPROVED_EXTRA_CHARGE"


def test_detention_above_free_hours_is_unapproved():
    result = _evaluate(
        _line(
            charge_type="detention",
            description="Detention",
            quantity=3,
            unit_price=10,
            line_total=30,
        ),
        terms=[
            _term(
                item_key="detention",
                description="Detention",
                unit_price=10,
                free_detention_hours=2,
            )
        ],
    )

    assert result["status"] == "flagged"
    assert result["reason_code"] == "UNAPPROVED_EXTRA_CHARGE"
    assert result["expected_amount"] == Decimal("10")


def test_low_confidence_match_rule():
    result = _evaluate(
        _line(charge_type="other", description="Unknown charge"),
        terms=[_term()],
    )

    assert result["status"] == "needs_review"
    assert result["reason_code"] == "LOW_CONFIDENCE_MATCH"


def test_exactly_at_tolerance_is_within_tolerance():
    result = _evaluate(
        _line(unit_price=120, line_total=115),
        terms=[_term(unit_price=100)],
        profile={"tolerance_dollars": 15},
    )

    assert result["status"] == "within_tolerance"
    assert result["reason_code"] == "WITHIN_TOLERANCE"
    assert result["difference"] == Decimal("15")


def test_custom_instruction_tolerance_overrides_profile():
    result = _evaluate(
        _line(unit_price=120, line_total=110),
        terms=[_term(unit_price=100)],
        profile={"tolerance_dollars": 15},
        batch={"custom_instructions": "Tolerance: $10"},
    )

    assert result["status"] == "within_tolerance"


def test_expired_contract_rate_needs_review():
    result = _evaluate(
        _line(),
        terms=[
            _term(
                effective_from="2025-01-01",
                effective_to="2025-12-31",
            )
        ],
    )

    assert result["status"] == "needs_review"
    assert result["reason_code"] == "LOW_CONFIDENCE_MATCH"


def test_missing_invoice_date_needs_review():
    result = _evaluate(
        _line(),
        document=_document(invoice_date=None),
    )

    assert result["status"] == "needs_review"
    assert result["reason_code"] == "LOW_CONFIDENCE_MATCH"


def test_missing_contract_dates_are_open_ended():
    result = _evaluate(
        _line(),
        terms=[_term(effective_from=None, effective_to=None)],
    )

    assert result["status"] == "match"
    assert result["reason_code"] == "MATCH"


def test_rules_step_saves_results_and_updates_totals():
    client = _Client()

    result = rules.run_rules_step(client, "batch")

    assert result["status"] == "complete"
    assert result["line_count"] == 2
    assert client.batches["batch"]["status"] == "complete"
    assert client.batches["batch"]["totals"] == {
        "billed": 114.0,
        "expected": 114.0,
        "overbilled": 0.0,
    }
    assert [row["status"] for row in client.audit_results] == [
        "match",
        "match",
    ]
