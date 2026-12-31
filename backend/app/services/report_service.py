import csv
import io
from datetime import datetime
from typing import List, Optional

from openpyxl import Workbook
from openpyxl.styles import Alignment, Font, PatternFill
from openpyxl.utils import get_column_letter
from reportlab.lib import colors
from reportlab.lib.pagesizes import landscape, letter
from reportlab.lib.styles import getSampleStyleSheet
from reportlab.platypus import Paragraph, SimpleDocTemplate, Spacer, Table, TableStyle


def generate_csv_bytes(headers: List[str], rows: List[List[str]]) -> bytes:
    buf = io.StringIO()
    writer = csv.writer(buf)
    writer.writerow(headers)
    for row in rows:
        writer.writerow(["" if v is None else str(v) for v in row])
    return buf.getvalue().encode("utf-8-sig")


def generate_excel_bytes(
    title: str,
    metadata: List[tuple[str, str]],
    headers: List[str],
    rows: List[List[object]],
    summary_headers: Optional[List[str]] = None,
    summary_rows: Optional[List[List[object]]] = None,
) -> bytes:
    wb = Workbook()
    ws = wb.active
    ws.title = "Student Summary" if summary_rows is not None else "Attendance Report"

    header_fill = PatternFill(start_color="0F172A", end_color="0F172A", fill_type="solid")
    header_font = Font(color="FFFFFF", bold=True, size=10)
    title_font = Font(bold=True, size=14, color="0F172A")

    ws.append([title])
    ws.cell(row=1, column=1).font = title_font
    for k, v in metadata:
        ws.append([k, v])
    ws.append(["Generated At", datetime.now().strftime("%Y-%m-%d %H:%M:%S")])
    ws.append([])

    def _write_table(sheet, tbl_headers, tbl_rows):
        start_row = sheet.max_row + 1
        sheet.append(tbl_headers)
        for col_idx in range(1, len(tbl_headers) + 1):
            c = sheet.cell(row=start_row, column=col_idx)
            c.fill = header_fill
            c.font = header_font
            c.alignment = Alignment(horizontal="center", vertical="center")
        for r in tbl_rows:
            sheet.append(["" if v is None else v for v in r])
        for col_idx, h in enumerate(tbl_headers, start=1):
            max_len = max([len(str(h))] + [len(str(r[col_idx - 1])) for r in tbl_rows[:200]] or [12])
            sheet.column_dimensions[get_column_letter(col_idx)].width = min(42, max(12, max_len + 3))

    if summary_headers and summary_rows is not None:
        _write_table(ws, summary_headers, summary_rows)
        ws_detail = wb.create_sheet("Session Records")
        _write_table(ws_detail, headers, rows)
    else:
        _write_table(ws, headers, rows)

    buf = io.BytesIO()
    wb.save(buf)
    return buf.getvalue()


def generate_pdf_bytes(
    title: str,
    subtitle: str,
    headers: List[str],
    rows: List[List[str]],
    meta_lines: Optional[List[str]] = None,
) -> bytes:
    buf = io.BytesIO()
    doc = SimpleDocTemplate(
        buf,
        pagesize=landscape(letter),
        leftMargin=26,
        rightMargin=26,
        topMargin=26,
        bottomMargin=26,
    )
    styles = getSampleStyleSheet()
    elements = [
        Paragraph(title, styles["Title"]),
        Paragraph(subtitle, styles["Normal"]),
    ]
    if meta_lines:
        for line in meta_lines:
            elements.append(Paragraph(line, styles["Normal"]))
    elements.append(
        Paragraph(f"Generated: {datetime.now().strftime('%Y-%m-%d %H:%M:%S')}", styles["Italic"])
    )
    elements.append(Spacer(1, 12))

    data = [headers] + [["" if v is None else str(v) for v in r] for r in rows]
    table = Table(data, repeatRows=1)
    table.setStyle(
        TableStyle(
            [
                ("BACKGROUND", (0, 0), (-1, 0), colors.HexColor("#0f172a")),
                ("TEXTCOLOR", (0, 0), (-1, 0), colors.white),
                ("FONTNAME", (0, 0), (-1, 0), "Helvetica-Bold"),
                ("FONTSIZE", (0, 0), (-1, 0), 8.5),
                ("FONTSIZE", (0, 1), (-1, -1), 7.5),
                ("ALIGN", (0, 0), (-1, -1), "LEFT"),
                ("VALIGN", (0, 0), (-1, -1), "MIDDLE"),
                ("ROWBACKGROUNDS", (0, 1), (-1, -1), [colors.white, colors.HexColor("#f8fafc")]),
                ("GRID", (0, 0), (-1, -1), 0.5, colors.HexColor("#cbd5e1")),
                ("TOPPADDING", (0, 0), (-1, -1), 4),
                ("BOTTOMPADDING", (0, 0), (-1, -1), 4),
            ]
        )
    )
    elements.append(table)
    doc.build(elements)
    return buf.getvalue()
