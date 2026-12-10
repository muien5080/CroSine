"""Deterministic invoice rules and the Supabase execution boundary."""

from collections.abc import Mapping
from datetime import date
from decimal import Decimal, InvalidOperation
import os
import re
from typing import Any


REQUIRED_ENV_VARS = (
    "SUPABASE_URL",
    "SUPABASE_ANON_KEY",
    "SUPABASE_SERVICE_ROLE_KEY",
    "OPENPARSER_API_KEY",
    "GEMINI_API_KEY",
    "GEMINI_MODEL",
    "GEMINI_TIER",
    "ADMIN_EMAIL",
)

CENT = Decimal("0.01")
MATCH = "MATCH"
WITHIN_TOLERANCE = "WITHIN_TOLERANCE"
LOW_CONFIDENCE_MATCH = "LOW_CONFIDENCE_MATCH"

EXTRA_CHARGE_WORDS = {
    "accessorial",
    "appointment",
    "detention",
    "hazmat",
    "layover",
    "liftgate",
    "lumper",
    "pallet",
    "restack",
    "storage",
    "stop",
    "stopoff",
    "wait",
}
CHARGE_ALIASES = {
    "fsc": "fuel",
    "fuel adj": "fuel",
    "fuel adjustment": "fuel",
    "fuel surcharge": "fuel",
}


def missing_required_env(
    environ: Mapping[str, str] | None = None,
) -> list[str]:
    """Return names of required variables that are absent or empty."""
    values = os.environ if environ is None else environ
    return [name for name in REQUIRED_ENV_VARS if not values.get(name)]


def _response_data(response: Any) -> list[dict[str, Any]]:
    data = getattr(response, "data", None)
    return data if isinstance(data, list) else []


def _decimal(value: Any) -> Decimal | None:
    if value is None or isinstance(value, bool):
        return None
    try:
        decimal_value = Decimal(str(value))
        return decimal_value if decimal_value.is_finite() else None
    except (InvalidOperation, ValueError):
        return None


def _normal(value: Any) -> str:
    return str(value).strip().lower() if value is not None else ""


def _normalized_text(value: Any) -> str:
    text = _normal(value)
    return " ".join(re.findall(r"[a-z0-9]+", text))


def _parse_date(value: Any) -> date | None:
    if isinstance(value, date):
        return value
    if not isinstance(value, str):
        return None
    try:
        return date.fromisoformat(value.strip())
    except ValueError:
        return None


def _tolerance_from_instructions(value: Any) -> Decimal | None:
    if not isinstance(value, str) or not value.strip():
        return None

    patterns = (
        r"(?:tolerance|within|allow(?:ed)?(?:\s+(?:difference|variance))?|"
        r"difference)[^\d$]*(?:USD\s*)?\$?\s*"
        r"(\d[\d,]*(?:\.\d+)?)",
        r"\$\s*(\d[\d,]*(?:\.\d+)?)",
        r"(\d[\d,]*(?:\.\d+)?)\s*(?:dollars?|USD)",
    )
    for pattern in patterns:
        match = re.search(pattern, value, flags=re.IGNORECASE)
        if match:
            return _decimal(match.group(1).replace(",", ""))
    return None


def _tolerance(batch: Mapping[str, Any], profile: Mapping[str, Any]) -> Decimal:
    instructions_tolerance = _tolerance_from_instructions(
        batch.get("custom_instructions")
    )
    if instructions_tolerance is not None:
        return max(instructions_tolerance, Decimal("0"))
    profile_tolerance = _decimal(profile.get("tolerance_dollars"))
    return max(profile_tolerance or Decimal("0"), Decimal("0"))


def _term_texts(term: Mapping[str, Any]) -> set[str]:
    texts = {
        _normalized_text(term.get("item_key")),
        _normalized_text(term.get("description")),
    }
    return {text for text in texts if text}


def _line_texts(line: Mapping[str, Any]) -> set[str]:
    texts = {
        _normalized_text(line.get("charge_type")),
        _normalized_text(line.get("description")),
    }
    aliases = {
        CHARGE_ALIASES.get(text, text)
        for text in texts
        if text
    }
    return {text for text in texts | aliases if text}


def _term_match_score(
    line: Mapping[str, Any],
    term: Mapping[str, Any],
) -> float:
    line_texts = _line_texts(line)
    term_texts = _term_texts(term)
    if line_texts & term_texts:
        return 1.0

    line_tokens = {
        token
        for text in line_texts
        for token in text.split()
    }
    term_tokens = {
        token
        for text in term_texts
        for token in text.split()
    }
    if line_tokens and term_tokens and line_tokens & term_tokens:
        return 0.9
    return 0.0


def _date_in_range(
    invoice_date: date,
    term: Mapping[str, Any],
) -> bool:
    from_value = term.get("effective_from")
    to_value = term.get("effective_to")
    effective_from = _parse_date(from_value)
    effective_to = _parse_date(to_value)
    if (
        from_value not in (None, "")
        and effective_from is None
    ) or (
        to_value not in (None, "")
        and effective_to is None
    ):
        return False
    if effective_from is not None and invoice_date < effective_from:
        return False
    if effective_to is not None and invoice_date > effective_to:
        return False
    return True


def _match_contract_term(
    line: Mapping[str, Any],
    terms: list[dict[str, Any]],
    invoice_date: date | None,
) -> tuple[dict[str, Any] | None, str]:
    candidates = [
        (term, _term_match_score(line, term))
        for term in terms
        if _term_match_score(line, term) >= 0.9
    ]
    if not candidates:
        return None, "no_match"
    if invoice_date is None:
        return None, "missing_date"

    valid = [
        (term, score)
        for term, score in candidates
        if _date_in_range(invoice_date, term)
    ]
    if not valid:
        return None, "expired"

    best_score = max(score for _, score in valid)
    best = [term for term, score in valid if score == best_score]
    if len(best) != 1:
        return None, "ambiguous"
    return best[0], "matched"


def _is_extra_charge(line: Mapping[str, Any]) -> bool:
    text = _normalized_text(
        f"{line.get('charge_type') or ''} "
        f"{line.get('description') or ''}"
    )
    tokens = set(text.split())
    return bool(tokens & EXTRA_CHARGE_WORDS)


def _duplicate_keys(
    documents: list[dict[str, Any]],
    all_lines: list[dict[str, Any]],
) -> tuple[set[str], set[str]]:
    documents_by_id = {
        document["id"]: document
        for document in documents
        if document.get("id")
    }
    invoice_groups: dict[tuple[str, str], set[str]] = {}
    for document in documents:
        if document.get("doc_type") != "invoice":
            continue
        vendor = _normalized_text(document.get("vendor_name"))
        number = _normalized_text(document.get("invoice_number"))
        if vendor and number:
            invoice_groups.setdefault((vendor, number), set()).add(document["id"])

    duplicate_documents = {
        document_id
        for document_ids in invoice_groups.values()
        if len(document_ids) > 1
        for document_id in document_ids
    }

    line_groups: dict[tuple[str, str, Decimal], set[str]] = {}
    for line in all_lines:
        document = documents_by_id.get(line.get("document_id"))
        if not document or document.get("doc_type") != "invoice":
            continue
        vendor = _normalized_text(document.get("vendor_name"))
        reference = _normalized_text(line.get("reference_number"))
        amount = _decimal(line.get("line_total"))
        if vendor and reference and amount is not None:
            line_groups.setdefault((vendor, reference, amount), set()).add(
                line.get("document_id")
            )

    duplicate_line_documents = {
        document_id
        for document_ids in line_groups.values()
        if len(document_ids) > 1
        for document_id in document_ids
    }
    return duplicate_documents, duplicate_line_documents


def _result(
    line: Mapping[str, Any],
    *,
    status: str,
    reason_code: str,
    expected: Decimal | None,
    billed: Decimal | None,
    explanation: str,
) -> dict[str, Any]:
    difference = (
        billed - expected
        if billed is not None and expected is not None
        else None
    )
    return {
        "line_item_id": line["id"],
        "batch_id": line["batch_id"],
        "user_id": line["user_id"],
        "status": status,
        "reason_code": reason_code,
        "expected_amount": expected,
        "billed_amount": billed,
        "difference": difference,
        "explanation": explanation,
    }


def _amount_result(
    line: Mapping[str, Any],
    *,
    expected: Decimal,
    billed: Decimal | None,
    tolerance: Decimal,
    rule_code: str,
    violation_explanation: str,
) -> dict[str, Any]:
    if billed is None:
        return _result(
            line,
            status="needs_review",
            reason_code=LOW_CONFIDENCE_MATCH,
            expected=expected,
            billed=None,
            explanation="The billed amount is missing, so the line cannot be verified.",
        )

    difference = billed - expected
    if difference == 0:
        return _result(
            line,
            status="match",
            reason_code=MATCH,
            expected=expected,
            billed=billed,
            explanation="The billed amount matches the contracted amount.",
        )
    if abs(difference) <= tolerance:
        return _result(
            line,
            status="within_tolerance",
            reason_code=WITHIN_TOLERANCE,
            expected=expected,
            billed=billed,
            explanation=(
                f"The billed amount differs by ${abs(difference):,.2f}, "
                "which is within the configured tolerance."
            ),
        )
    return _result(
        line,
        status="flagged",
        reason_code=rule_code,
        expected=expected,
        billed=billed,
        explanation=violation_explanation,
    )


def _price_result(
    line: Mapping[str, Any],
    *,
    expected: Decimal,
    billed: Decimal | None,
    tolerance: Decimal,
) -> dict[str, Any]:
    if billed is None:
        return _result(
            line,
            status="needs_review",
            reason_code=LOW_CONFIDENCE_MATCH,
            expected=expected,
            billed=None,
            explanation="The billed amount is missing, so the contract price cannot be verified.",
        )

    difference = billed - expected
    if difference != 0 and abs(difference) <= tolerance:
        return _result(
            line,
            status="within_tolerance",
            reason_code=WITHIN_TOLERANCE,
            expected=expected,
            billed=billed,
            explanation=(
                f"The billed amount differs by ${abs(difference):,.2f}, "
                "which is within the configured tolerance."
            ),
        )
    if difference == 0 or abs(difference) > tolerance:
        return _result(
            line,
            status="flagged",
            reason_code="PRICE_ABOVE_CONTRACT",
            expected=expected,
            billed=billed,
            explanation="The billed unit price is above the contract price for this invoice date.",
        )
    return _result(
        line,
        status="needs_review",
        reason_code=LOW_CONFIDENCE_MATCH,
        expected=expected,
        billed=billed,
        explanation="The contract price difference could not be verified.",
    )


def _evaluate_line(
    line: Mapping[str, Any],
    *,
    document: Mapping[str, Any] | None,
    terms: list[dict[str, Any]],
    lines: list[dict[str, Any]],
    tolerance: Decimal,
    duplicate: bool,
) -> dict[str, Any]:
    billed = _decimal(line.get("line_total"))
    invoice_date = _parse_date(
        document.get("invoice_date") if document else None
    )

    if duplicate:
        return _result(
            line,
            status="flagged",
            reason_code="DUPLICATE_INVOICE",
            expected=None,
            billed=billed,
            explanation="This invoice line duplicates another invoice for the same vendor.",
        )

    if document and document.get("math_check_passed") is False:
        return _result(
            line,
            status="flagged",
            reason_code="MATH_MISMATCH",
            expected=None,
            billed=billed,
            explanation="The invoice document failed its math check.",
        )

    term, match_status = _match_contract_term(line, terms, invoice_date)
    if term is not None:
        contract_price = _decimal(term.get("unit_price"))
        line_unit_price = _decimal(line.get("unit_price"))
        quantity = _decimal(line.get("quantity"))
        if (
            contract_price is not None
            and line_unit_price is not None
            and line_unit_price > contract_price
        ):
            if quantity is None:
                return _result(
                    line,
                    status="needs_review",
                    reason_code=LOW_CONFIDENCE_MATCH,
                    expected=None,
                    billed=billed,
                    explanation="The line quantity is missing, so the contract price cannot be verified.",
                )
            expected = quantity * contract_price
            return _price_result(
                line,
                expected=expected,
                billed=billed,
                tolerance=tolerance,
            )

    if "fuel" in _line_texts(line):
        if term is None:
            return _result(
                line,
                status="needs_review",
                reason_code=LOW_CONFIDENCE_MATCH,
                expected=None,
                billed=billed,
                explanation="The fuel line could not be matched confidently to a contract item.",
            )
        fuel_rule = term.get("fuel_rule_json")
        percentage = (
            _decimal(fuel_rule.get("percentage"))
            if isinstance(fuel_rule, dict)
            else None
        )
        basis = _normal(
            fuel_rule.get("basis") if isinstance(fuel_rule, dict) else None
        )
        reference = _normal(line.get("reference_number"))
        base = None
        if basis in {"", "linehaul", "line haul"} and reference:
            for base_line in lines:
                if (
                    _normal(base_line.get("charge_type")) == "linehaul"
                    and _normal(base_line.get("reference_number")) == reference
                ):
                    base = _decimal(base_line.get("line_total"))
                    break
        elif basis in {"subtotal", "invoice subtotal"} and document:
            base = _decimal(document.get("subtotal"))
        elif basis in {"total", "invoice total", "total billed"} and document:
            base = _decimal(document.get("total_billed"))
        if percentage is None or base is None:
            return _result(
                line,
                status="needs_review",
                reason_code=LOW_CONFIDENCE_MATCH,
                expected=None,
                billed=billed,
                explanation="The fuel rule or matching linehaul base is missing.",
            )
        expected = base * percentage / Decimal("100")
        return _amount_result(
            line,
            expected=expected,
            billed=billed,
            tolerance=tolerance,
            rule_code="FUEL_SURCHARGE_MISMATCH",
            violation_explanation="The billed fuel surcharge differs from the contract fuel rule.",
        )

    if _is_extra_charge(line):
        if term is None:
            status = (
                "needs_review"
                if not terms or match_status != "no_match"
                else "flagged"
            )
            reason = "UNAPPROVED_EXTRA_CHARGE"
            explanation = (
                "There is not enough contract evidence to determine whether this extra charge is approved."
                if not terms
                else "This extra charge is not covered by the contract."
            )
            return _result(
                line,
                status=status,
                reason_code=reason,
                expected=None,
                billed=billed,
                explanation=explanation,
            )

        charge = _normal(line.get("charge_type"))
        if charge == "detention" or "detention" in _normalized_text(
            line.get("description")
        ):
            quantity = _decimal(line.get("quantity"))
            free_hours = _decimal(term.get("free_detention_hours"))
            if quantity is None or free_hours is None:
                return _result(
                    line,
                    status="needs_review",
                    reason_code="UNAPPROVED_EXTRA_CHARGE",
                    expected=None,
                    billed=billed,
                    explanation="The detention hours or free-hours allowance is missing.",
                )
            billable_hours = max(quantity - free_hours, Decimal("0"))
            unit_price = _decimal(term.get("unit_price"))
            expected = (
                billable_hours * unit_price
                if unit_price is not None
                else None
            )
            if quantity > free_hours:
                return _result(
                    line,
                    status="flagged",
                    reason_code="UNAPPROVED_EXTRA_CHARGE",
                    expected=expected,
                    billed=billed,
                    explanation="The detention hours exceed the contract's free-hours allowance.",
                )
            if expected is None:
                return _result(
                    line,
                    status="needs_review",
                    reason_code="UNAPPROVED_EXTRA_CHARGE",
                    expected=None,
                    billed=billed,
                    explanation="The detention contract price is missing.",
                )
            if billed is None:
                return _result(
                    line,
                    status="needs_review",
                    reason_code=LOW_CONFIDENCE_MATCH,
                    expected=expected,
                    billed=None,
                    explanation="The billed amount is missing, so the detention charge cannot be verified.",
                )
            return _amount_result(
                line,
                expected=expected,
                billed=billed,
                tolerance=tolerance,
                rule_code="UNAPPROVED_EXTRA_CHARGE",
                violation_explanation="The detention charge is not covered by the contract's free-hours allowance.",
            )

        quantity = _decimal(line.get("quantity"))
        unit_price = _decimal(term.get("unit_price"))
        if quantity is None or unit_price is None:
            return _result(
                line,
                status="needs_review",
                reason_code="UNAPPROVED_EXTRA_CHARGE",
                expected=None,
                billed=billed,
                explanation="The extra-charge quantity or contract price is missing.",
            )
        expected = quantity * unit_price
        return _amount_result(
            line,
            expected=expected,
            billed=billed,
            tolerance=tolerance,
            rule_code="UNAPPROVED_EXTRA_CHARGE",
            violation_explanation="The extra charge is not covered by the contract.",
        )

    if term is None:
        return _result(
            line,
            status="needs_review",
            reason_code=LOW_CONFIDENCE_MATCH,
            expected=None,
            billed=billed,
            explanation="The invoice line could not be matched confidently to a contract item.",
        )

    quantity = _decimal(line.get("quantity"))
    contract_price = _decimal(term.get("unit_price"))
    if quantity is None or contract_price is None:
        return _result(
            line,
            status="needs_review",
            reason_code=LOW_CONFIDENCE_MATCH,
            expected=None,
            billed=billed,
            explanation="The line quantity or contract price is missing.",
        )
    expected = quantity * contract_price
    return _amount_result(
        line,
        expected=expected,
        billed=billed,
        tolerance=tolerance,
        rule_code=LOW_CONFIDENCE_MATCH,
        violation_explanation="The billed amount does not match the contract amount.",
    )


def evaluate_batch(
    batch: Mapping[str, Any],
    profile: Mapping[str, Any],
    documents: list[dict[str, Any]],
    contract_terms: list[dict[str, Any]],
    lines: list[dict[str, Any]],
    all_lines: list[dict[str, Any]],
) -> dict[str, Any]:
    """Evaluate one batch with pure deterministic Python functions."""
    tolerance = _tolerance(batch, profile)
    duplicate_documents, duplicate_line_documents = _duplicate_keys(
        documents,
        all_lines,
    )
    documents_by_id = {
        document["id"]: document
        for document in documents
        if document.get("id")
    }

    results = []
    for line in lines:
        document = documents_by_id.get(line.get("document_id"))
        duplicate = (
            line.get("document_id") in duplicate_documents
            or line.get("document_id") in duplicate_line_documents
        )
        results.append(
            _evaluate_line(
                line,
                document=document,
                terms=contract_terms,
                lines=lines,
                tolerance=tolerance,
                duplicate=duplicate,
            )
        )

    billed = sum(
        (row["billed_amount"] for row in results if row["billed_amount"] is not None),
        Decimal("0"),
    )
    expected = sum(
        (
            row["expected_amount"]
            for row in results
            if row["expected_amount"] is not None
        ),
        Decimal("0"),
    )
    overbilled = sum(
        (
            max(row["difference"], Decimal("0"))
            for row in results
            if row["difference"] is not None
        ),
        Decimal("0"),
    )
    return {
        "audit_results": results,
        "totals": {
            "billed": billed,
            "expected": expected,
            "overbilled": overbilled,
        },
        "flagged_count": sum(row["status"] == "flagged" for row in results),
        "needs_review_count": sum(
            row["status"] == "needs_review" for row in results
        ),
    }


def _to_database_row(row: Mapping[str, Any]) -> dict[str, Any]:
    def money(value: Decimal | None) -> float | None:
        return float(value) if value is not None else None

    return {
        **row,
        "expected_amount": money(row.get("expected_amount")),
        "billed_amount": money(row.get("billed_amount")),
        "difference": money(row.get("difference")),
    }


def run_rules_step(client: Any, batch_id: str) -> dict[str, Any]:
    """Load one batch, evaluate it, and save audit results."""
    try:
        batch_response = (
            client.table("batches")
            .select("id,user_id,status,custom_instructions")
            .eq("id", batch_id)
            .limit(1)
            .execute()
        )
        batches = _response_data(batch_response)
        if not batches:
            raise RuntimeError("Batch not found")
        batch = batches[0]
        user_id = batch["user_id"]

        profile_response = (
            client.table("profiles")
            .select("tolerance_dollars")
            .eq("id", user_id)
            .limit(1)
            .execute()
        )
        profiles = _response_data(profile_response)
        profile = profiles[0] if profiles else {}

        terms_response = (
            client.table("contract_terms")
            .select(
                "item_key,description,unit_price,effective_from,"
                "effective_to,fuel_rule_json,free_detention_hours"
            )
            .eq("batch_id", batch_id)
            .execute()
        )
        terms = _response_data(terms_response)

        lines_response = (
            client.table("line_items")
            .select(
                "id,batch_id,user_id,document_id,charge_type,"
                "description,reference_number,quantity,unit_price,"
                "line_total,confidence"
            )
            .eq("batch_id", batch_id)
            .execute()
        )
        lines = _response_data(lines_response)

        all_lines_response = (
            client.table("line_items")
            .select(
                "id,batch_id,user_id,document_id,charge_type,"
                "description,reference_number,quantity,unit_price,"
                "line_total,confidence"
            )
            .eq("user_id", user_id)
            .execute()
        )
        all_lines = _response_data(all_lines_response)

        documents_response = (
            client.table("documents")
            .select(
                "id,batch_id,user_id,doc_type,vendor_name,"
                "invoice_number,invoice_date,subtotal,total_billed,"
                "math_check_passed"
            )
            .eq("user_id", user_id)
            .execute()
        )
        documents = _response_data(documents_response)

        evaluated = evaluate_batch(
            batch,
            profile,
            documents,
            terms,
            lines,
            all_lines,
        )
        database_rows = [
            _to_database_row(row)
            for row in evaluated["audit_results"]
        ]

        client.table("audit_results").delete().eq(
            "batch_id", batch_id
        ).execute()
        if database_rows:
            client.table("audit_results").insert(database_rows).execute()

        totals = {
            key: float(value)
            for key, value in evaluated["totals"].items()
        }
        client.table("batches").update(
            {
                "status": "complete",
                "totals": totals,
                "flagged_count": evaluated["flagged_count"],
                "needs_review_count": evaluated["needs_review_count"],
                "error_message": None,
            }
        ).eq("id", batch_id).execute()
        return {
            "batch_id": batch_id,
            "status": "complete",
            "line_count": len(database_rows),
            "flagged_count": evaluated["flagged_count"],
            "needs_review_count": evaluated["needs_review_count"],
        }
    except Exception as error:
        try:
            client.table("batches").update(
                {
                    "status": "failed",
                    "error_message": str(error).strip()
                    or error.__class__.__name__,
                }
            ).eq("id", batch_id).execute()
        except Exception as update_error:
            raise RuntimeError(
                f"{error}; could not mark batch failed: {update_error}"
            ) from error
        raise
