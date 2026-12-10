"""Report generation adapters."""

from collections.abc import Sequence
from csv import writer
from dataclasses import dataclass
from decimal import Decimal, InvalidOperation
from io import BytesIO, StringIO
from pathlib import Path
from typing import Any, BinaryIO

import pandas as pd
from reportlab.lib import colors
from reportlab.lib.pagesizes import letter
from reportlab.lib.styles import ParagraphStyle, getSampleStyleSheet
from reportlab.lib.units import inch
from reportlab.pdfgen.canvas import Canvas
from reportlab.platypus import (
    LongTable,
    Paragraph,
    SimpleDocTemplate,
    Spacer,
    Table,
    TableStyle,
)


CENT = Decimal("0.01")


@dataclass(frozen=True)
class ReportLine:
    invoice: str
    carrier: str
    charge: str
    agreed_price: Decimal
    billed_price: Decimal
    difference: Decimal
    reason: str
    status: str
    explanation: str = ""


def _decimal(value: Any) -> Decimal:
    if value is None or isinstance(value, bool):
        return Decimal("0")
    try:
        decimal_value = Decimal(str(value))
        return decimal_value if decimal_value.is_finite() else Decimal("0")
    except (InvalidOperation, ValueError):
        return Decimal("0")


def _money(value: Any) -> str:
    amount = _decimal(value).quantize(CENT)
    return f"${amount:,.2f}"


def _signed_money(value: Any) -> str:
    amount = _decimal(value).quantize(CENT)
    if amount > 0:
        return f"+{_money(amount)}"
    return _money(amount)


def build_summary(
    *,
    billed: Any,
    expected: Any,
    overbilled: Any,
    flagged_count: int,
    needs_review_count: int,
) -> str:
    """Return a plain-English audit summary."""
    return (
        f"We reviewed the audit and found {_money(billed)} in billed charges "
        f"against {_money(expected)} expected. The audit identified "
        f"{_money(overbilled)} in overbilling across {flagged_count} flagged "
        f"{'line' if flagged_count == 1 else 'lines'}; "
        f"{needs_review_count} "
        f"{'line needs' if needs_review_count == 1 else 'lines need'} "
        "a human check."
    )


def _footer(canvas: Canvas, document: Any) -> None:
    canvas.saveState()
    canvas.setStrokeColor(colors.HexColor("#D7DEE4"))
    canvas.line(72, 42, letter[0] - 72, 42)
    canvas.setFont("Helvetica", 9)
    canvas.setFillColor(colors.HexColor("#566573"))
    canvas.drawString(72, 27, "Prepared by CroSine")
    canvas.drawRightString(
        letter[0] - 72,
        27,
        f"Page {document.page}",
    )
    canvas.restoreState()


def create_audit_pdf_report(
    output: Path | str | BinaryIO,
    *,
    company_name: str,
    report_date: str,
    billed: Any,
    expected: Any,
    overbilled: Any,
    flagged_count: int,
    needs_review_count: int,
    summary: str,
    lines: Sequence[ReportLine],
    needs_review_lines: Sequence[ReportLine],
) -> None:
    """Write a clean, audit-specific PDF report."""
    if isinstance(output, Path):
        output = str(output)
    styles = getSampleStyleSheet()
    title_style = ParagraphStyle(
        "AuditTitle",
        parent=styles["Title"],
        fontName="Helvetica-Bold",
        fontSize=22,
        leading=26,
        textColor=colors.HexColor("#163B4A"),
        spaceAfter=4,
    )
    meta_style = ParagraphStyle(
        "AuditMeta",
        parent=styles["Normal"],
        fontName="Helvetica",
        fontSize=10,
        leading=14,
        textColor=colors.HexColor("#566573"),
    )
    heading_style = ParagraphStyle(
        "AuditHeading",
        parent=styles["Heading2"],
        fontName="Helvetica-Bold",
        fontSize=13,
        leading=16,
        textColor=colors.HexColor("#163B4A"),
        spaceBefore=10,
        spaceAfter=7,
    )
    body_style = ParagraphStyle(
        "AuditBody",
        parent=styles["BodyText"],
        fontName="Helvetica",
        fontSize=9,
        leading=13,
        textColor=colors.HexColor("#263238"),
    )
    table_style = ParagraphStyle(
        "AuditTable",
        parent=styles["Normal"],
        fontName="Helvetica",
        fontSize=7,
        leading=9,
        textColor=colors.HexColor("#263238"),
    )
    table_header_style = ParagraphStyle(
        "AuditTableHeader",
        parent=table_style,
        fontName="Helvetica-Bold",
        textColor=colors.white,
        alignment=1,
    )

    document = SimpleDocTemplate(
        output,
        pagesize=letter,
        rightMargin=54,
        leftMargin=54,
        topMargin=54,
        bottomMargin=54,
        title="CroSine Freight & Carrier Audit",
        author="CroSine",
    )
    story: list[Any] = [
        Paragraph("Freight & Carrier Audit", title_style),
        Paragraph(
            f"{company_name} &nbsp;&nbsp;|&nbsp;&nbsp; {report_date}",
            meta_style,
        ),
        Spacer(1, 0.18 * inch),
    ]

    totals_table = Table(
        [
            ["Billed", "Expected", "Overbilled"],
            [_money(billed), _money(expected), _money(overbilled)],
            ["Flagged", "Needs review", ""],
            [str(flagged_count), str(needs_review_count), ""],
        ],
        colWidths=[(letter[0] - 108) / 3] * 3,
    )
    totals_table.setStyle(
        TableStyle(
            [
                ("BACKGROUND", (0, 0), (-1, 0), colors.HexColor("#163B4A")),
                ("BACKGROUND", (0, 2), (-1, 2), colors.HexColor("#163B4A")),
                ("TEXTCOLOR", (0, 0), (-1, 0), colors.white),
                ("TEXTCOLOR", (0, 2), (-1, 2), colors.white),
                ("FONTNAME", (0, 0), (-1, 0), "Helvetica-Bold"),
                ("FONTNAME", (0, 2), (-1, 2), "Helvetica-Bold"),
                ("FONTNAME", (0, 1), (-1, 1), "Helvetica-Bold"),
                ("FONTNAME", (0, 3), (-1, 3), "Helvetica-Bold"),
                ("FONTSIZE", (0, 0), (-1, -1), 9),
                ("ALIGN", (0, 0), (-1, -1), "CENTER"),
                ("VALIGN", (0, 0), (-1, -1), "MIDDLE"),
                ("GRID", (0, 0), (-1, -1), 0.5, colors.HexColor("#D7DEE4")),
                ("TOPPADDING", (0, 0), (-1, -1), 7),
                ("BOTTOMPADDING", (0, 0), (-1, -1), 7),
            ]
        )
    )
    story.extend(
        [
            totals_table,
            Spacer(1, 0.18 * inch),
            Paragraph("Summary", heading_style),
            Paragraph(summary, body_style),
            Paragraph("Flagged and confirmed lines", heading_style),
        ]
    )

    if lines:
        table_data = [
            [
                Paragraph("Invoice", table_header_style),
                Paragraph("Carrier", table_header_style),
                Paragraph("Charge", table_header_style),
                Paragraph("Agreed", table_header_style),
                Paragraph("Billed", table_header_style),
                Paragraph("Difference", table_header_style),
                Paragraph("Status", table_header_style),
                Paragraph("Reason", table_header_style),
            ]
        ]
        for line in lines:
            table_data.append(
                [
                    Paragraph(line.invoice, table_style),
                    Paragraph(line.carrier, table_style),
                    Paragraph(line.charge, table_style),
                    Paragraph(_money(line.agreed_price), table_style),
                    Paragraph(_money(line.billed_price), table_style),
                    Paragraph(_signed_money(line.difference), table_style),
                    Paragraph(line.status, table_style),
                    Paragraph(line.reason, table_style),
                ]
            )
        line_table = LongTable(
            table_data,
            colWidths=[
                0.72 * inch,
                0.84 * inch,
                0.82 * inch,
                0.62 * inch,
                0.62 * inch,
                0.68 * inch,
                0.62 * inch,
                1.02 * inch,
            ],
            repeatRows=1,
        )
        line_table.setStyle(
            TableStyle(
                [
                    ("BACKGROUND", (0, 0), (-1, 0), colors.HexColor("#163B4A")),
                    ("GRID", (0, 0), (-1, -1), 0.35, colors.HexColor("#D7DEE4")),
                    ("VALIGN", (0, 0), (-1, -1), "TOP"),
                    ("ROWBACKGROUNDS", (0, 1), (-1, -1), [colors.white, colors.HexColor("#F6F8FA")]),
                    ("LEFTPADDING", (0, 0), (-1, -1), 4),
                    ("RIGHTPADDING", (0, 0), (-1, -1), 4),
                    ("TOPPADDING", (0, 0), (-1, -1), 4),
                    ("BOTTOMPADDING", (0, 0), (-1, -1), 4),
                ]
            )
        )
        story.append(line_table)
    else:
        story.append(
            Paragraph(
                "No flagged or confirmed lines were found.",
                body_style,
            )
        )

    story.append(Paragraph("Lines needing a human check", heading_style))
    if needs_review_lines:
        for line in needs_review_lines:
            story.append(
                Paragraph(
                    f"<b>{line.invoice}</b> · {line.carrier} · "
                    f"{line.charge} · {line.reason}",
                    body_style,
                )
            )
    else:
        story.append(
            Paragraph(
                "No lines currently need a human check.",
                body_style,
            )
        )

    document.build(story, onFirstPage=_footer, onLaterPages=_footer)


def create_csv_report(
    output: Path | str | BinaryIO,
    rows: Sequence[ReportLine],
) -> None:
    """Write UTF-8 CSV with a BOM for Excel compatibility."""
    if isinstance(output, (str, Path)):
        with Path(output).open("w", encoding="utf-8-sig", newline="") as stream:
            _write_csv(stream, rows)
        return
    text_stream = StringIO(newline="")
    _write_csv(text_stream, rows)
    output.write(text_stream.getvalue().encode("utf-8-sig"))


def _write_csv(stream: Any, rows: Sequence[ReportLine]) -> None:
    csv_writer = writer(stream)
    csv_writer.writerow(
        [
            "Invoice",
            "Carrier",
            "Charge",
            "Agreed price",
            "Billed price",
            "Difference",
            "Reason",
        ]
    )
    for row in rows:
        csv_writer.writerow(
            [
                row.invoice,
                row.carrier,
                row.charge,
                _money(row.agreed_price),
                _money(row.billed_price),
                _signed_money(row.difference),
                row.reason,
            ]
        )


def csv_report_bytes(rows: Sequence[ReportLine]) -> bytes:
    output = BytesIO()
    create_csv_report(output, rows)
    return output.getvalue()


def build_dispute_message(rows: Sequence[ReportLine]) -> str:
    """Build plain-text dispute emails grouped by carrier."""
    grouped: dict[str, list[ReportLine]] = {}
    for row in rows:
        grouped.setdefault(row.carrier, []).append(row)

    if not grouped:
        return "No flagged lines are available for a dispute message."

    emails: list[str] = []
    for carrier, carrier_rows in grouped.items():
        total = sum(
            (row.difference for row in carrier_rows),
            Decimal("0"),
        ).quantize(CENT)
        lines = "\n".join(
            (
                f"- Invoice {row.invoice}, {row.charge}: "
                f"billed {_money(row.billed_price)} vs. agreed "
                f"{_money(row.agreed_price)} "
                f"({_signed_money(row.difference)}). {row.reason}"
            )
            for row in carrier_rows
        )
        emails.append(
            f"Subject: Freight invoice dispute — {carrier}\n\n"
            f"Hello {carrier} Team,\n\n"
            f"During our freight invoice review, we found "
            f"{len(carrier_rows)} billing "
            f"{'discrepancy' if len(carrier_rows) == 1 else 'discrepancies'} "
            f"totaling {_money(total)} above our agreed rates:\n\n"
            f"{lines}\n\n"
            "Please review these lines and issue revised invoices or credit "
            "memos for the overbilled amount.\n\n"
            "Thank you."
        )
    return "\n\n---\n\n".join(emails)


def create_pdf_report(output: Path | str, title: str, rows: list[list[str]]) -> None:
    """Write a simple PDF report."""
    canvas = Canvas(str(output), pagesize=letter)
    canvas.setFont("Helvetica-Bold", 16)
    canvas.drawString(72, 750, title)
    canvas.setFont("Helvetica", 11)
    y = 720
    for row in rows:
        canvas.drawString(72, y, " | ".join(row))
        y -= 18
    canvas.save()


def create_excel_report(output: Path | str, rows: list[dict[str, object]]) -> None:
    """Write tabular report rows to Excel."""
    pd.DataFrame(rows).to_excel(output, index=False, engine="openpyxl")
