"""Render a DocAtlas report with clickable references in both download formats."""

from __future__ import annotations

from io import BytesIO
from pathlib import Path
from urllib.parse import urlsplit
from xml.sax.saxutils import escape, quoteattr
import os
import re


def validate_report(report: dict, source_count: int) -> dict:
    def text(value: object, limit: int) -> str:
        if not isinstance(value, str) or not value.strip() or len(value) > limit:
            raise ValueError("Nội dung báo cáo không hợp lệ.")
        if any(ord(char) < 32 and char not in "\t\r\n" for char in value):
            raise ValueError("Báo cáo chứa ký tự không hợp lệ.")
        return value.strip()

    if not isinstance(report, dict):
        raise ValueError("Nội dung báo cáo không hợp lệ.")
    sections = report.get("sections")
    if not isinstance(sections, list) or not 1 <= len(sections) <= 8:
        raise ValueError("Báo cáo cần có các mục nội dung.")
    checked = []
    for section in sections:
        if not isinstance(section, dict) or not isinstance(section.get("items"), list) or not 1 <= len(section["items"]) <= 12:
            raise ValueError("Mỗi mục báo cáo cần có nội dung.")
        items = []
        for item in section["items"]:
            references = item.get("sources") if isinstance(item, dict) else None
            if not isinstance(references, list) or not references or any(type(n) is not int or not 1 <= n <= source_count for n in references):
                raise ValueError("Báo cáo có nhận định thiếu trích dẫn hợp lệ.")
            checked_item = {"text": text(item.get("text"), 2500), "sources": list(dict.fromkeys(references))}
            if "evidence" in item:
                evidence = item["evidence"]
                if (
                    not isinstance(evidence, list) or not 1 <= len(evidence) <= 2
                    or any(not isinstance(entry, dict) or entry.get("source") not in references for entry in evidence)
                ):
                    raise ValueError("Đoạn đối chiếu không có nguồn hợp lệ.")
                checked_item["evidence"] = [
                    {"source": entry["source"], "quote": text(entry.get("quote"), 500)} for entry in evidence
                ]
            items.append(checked_item)
        checked.append({"heading": text(section.get("heading"), 180), "items": items})
    return {"title": text(report.get("title"), 240), "sections": checked}


def validate_sources(value: object, origin: str) -> list[dict[str, str]]:
    if not isinstance(value, list) or not 1 <= len(value) <= 16:
        raise ValueError("Danh sách trích dẫn không hợp lệ.")
    sources = []
    for source in value:
        href = source.get("href", "") if isinstance(source, dict) else ""
        if not isinstance(href, str) or len(href) > 4096 or not re.fullmatch(
            r"/api/packages/\d+/(?:files/[^?#\s]+(?:#[^\s]+)?|pdf#page=[1-9]\d*)", href
        ):
            raise ValueError("Đường dẫn nguồn phải trỏ đến tài liệu trong DocAtlas.")
        path = urlsplit(href)
        if path.scheme or path.netloc or path.query or "\\" in href:
            raise ValueError("Đường dẫn nguồn không hợp lệ.")
        label = source.get("label", "")
        if not isinstance(label, str) or not label.strip() or len(label) > 900 or any(ord(char) < 32 for char in label):
            raise ValueError("Tên nguồn không hợp lệ.")
        sources.append({"label": label.strip(), "href": origin + href})
    return sources


def report_blocks(report: dict, sources: list[dict[str, str]], source_line: str):
    yield "title", [(report["title"], "")]
    if source_line:
        yield "metadata", [(source_line, "")]
    used = set()
    for section in report["sections"]:
        yield "heading", [(section["heading"], "")]
        for item in section["items"]:
            used.update(item["sources"])
            yield "body", [(item["text"], "")] + [
                (f" [{n}]", sources[n - 1]["href"]) for n in item["sources"]
            ]
            for evidence in item.get("evidence", ()):
                n = evidence["source"]
                yield "reference", [(f"[{n}]", sources[n - 1]["href"]), (f"  “{evidence['quote']}”", "")]
    yield "heading", [("Tài liệu trích dẫn", "")]
    for n in sorted(used):
        yield "reference", [(f"[{n}] {sources[n - 1]['label']}", sources[n - 1]["href"])]


def render_docx(blocks) -> bytes:
    from docx import Document
    from docx.opc.constants import RELATIONSHIP_TYPE as RT
    from docx.oxml import OxmlElement
    from docx.oxml.ns import qn
    from docx.shared import Mm, Pt, RGBColor

    document = Document()
    document.core_properties.author = "DocAtlas"
    section = document.sections[0]
    section.page_width, section.page_height = Mm(210), Mm(297)
    section.left_margin = section.right_margin = Mm(23)
    section.top_margin = section.bottom_margin = Mm(20)
    styles = {"title": "Title", "heading": "Heading 1", "body": "Normal", "metadata": "Subtitle", "reference": "Normal"}
    for style, size in {"Title": 24, "Heading 1": 14, "Normal": 11, "Subtitle": 10}.items():
        font = document.styles[style].font
        font.name = "Arial"
        font.size = Pt(size)
        font.color.rgb = RGBColor.from_string("475569" if style == "Subtitle" else "000000")
    title_style = document.styles["Title"]
    title_style.font.bold = True
    for element in title_style.element.xpath(".//w:pBdr"):
        element.getparent().remove(element)
    title_style.paragraph_format.space_after = Pt(8)
    heading_format = document.styles["Heading 1"].paragraph_format
    heading_format.space_before = Pt(12)
    heading_format.space_after = Pt(4)
    document.styles["Normal"].paragraph_format.space_after = Pt(7)
    document.styles["Normal"].paragraph_format.line_spacing = 1.17
    for role, parts in blocks:
        paragraph = document.add_paragraph(style=styles[role])
        if role == "title":
            document.core_properties.title = parts[0][0]
        if role == "reference":
            paragraph.paragraph_format.space_after = Pt(2)
        for text, href in parts:
            if not href:
                paragraph.add_run(text)
                continue
            link = OxmlElement("w:hyperlink")
            link.set(qn("r:id"), paragraph.part.relate_to(href, RT.HYPERLINK, is_external=True))
            run = OxmlElement("w:r")
            properties = OxmlElement("w:rPr")
            color = OxmlElement("w:color")
            color.set(qn("w:val"), "2455A0")
            underline = OxmlElement("w:u")
            underline.set(qn("w:val"), "single")
            properties.extend((color, underline))
            if role == "reference":
                size = OxmlElement("w:sz")
                size.set(qn("w:val"), "19")
                properties.append(size)
            run.append(properties)
            element = OxmlElement("w:t")
            element.set(qn("xml:space"), "preserve")
            element.text = text
            run.append(element)
            link.append(run)
            paragraph._p.append(link)
    output = BytesIO()
    document.save(output)
    return output.getvalue()


def render_pdf(blocks) -> bytes:
    from reportlab.lib import colors
    from reportlab.lib.pagesizes import A4
    from reportlab.lib.styles import ParagraphStyle
    from reportlab.lib.units import mm
    from reportlab.pdfbase import pdfmetrics
    from reportlab.pdfbase.ttfonts import TTFont
    from reportlab.platypus import Paragraph, SimpleDocTemplate

    fonts = Path(os.getenv("WINDIR", r"C:\Windows")) / "Fonts"
    regular, bold = fonts / "arial.ttf", fonts / "arialbd.ttf"
    if not regular.is_file() or not bold.is_file():
        regular = Path("/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf")
        bold = regular.with_name("DejaVuSans-Bold.ttf")
    if not regular.is_file() or not bold.is_file():
        raise RuntimeError("Không tìm thấy font Arial hoặc DejaVu Sans để xuất PDF tiếng Việt.")
    pdfmetrics.registerFont(TTFont("DocAtlasRegular", str(regular)))
    pdfmetrics.registerFont(TTFont("DocAtlasBold", str(bold)))
    normal = ParagraphStyle("ReportBody", fontName="DocAtlasRegular", fontSize=10.5, leading=15, spaceAfter=7)
    styles = {
        "title": ParagraphStyle("ReportTitle", parent=normal, fontName="DocAtlasBold", fontSize=23, leading=28, spaceAfter=10, keepWithNext=True),
        "metadata": ParagraphStyle("ReportMetadata", parent=normal, fontSize=9, leading=13, textColor=colors.HexColor("#475569"), spaceAfter=16),
        "heading": ParagraphStyle("ReportHeading", parent=normal, fontName="DocAtlasBold", fontSize=13, leading=17, spaceBefore=9, spaceAfter=5, keepWithNext=True),
        "body": normal,
        "reference": ParagraphStyle("ReportReference", parent=normal, fontSize=9.5, leading=13, spaceAfter=2),
    }
    output = BytesIO()
    blocks = list(blocks)
    pdf = SimpleDocTemplate(output, pagesize=A4, leftMargin=23 * mm, rightMargin=23 * mm, topMargin=20 * mm, bottomMargin=20 * mm, title=blocks[0][1][0][0], author="DocAtlas")
    pdf.build([
        Paragraph("".join(
            f'<a href={quoteattr(href)} color="#2455A0"><u>{escape(text)}</u></a>' if href else escape(text).replace("\n", "<br/>")
            for text, href in parts
        ), styles[role])
        for role, parts in blocks
    ])
    return output.getvalue()


def export_report(data: dict, file_format: str, origin: str) -> tuple[bytes, str]:
    sources = validate_sources(data.get("sources"), origin)
    report = validate_report(data, len(sources))
    source_line = data.get("document_label", "")
    if not isinstance(source_line, str) or len(source_line) > 900 or any(ord(char) < 32 for char in source_line):
        raise ValueError("Tên tài liệu không hợp lệ.")
    blocks = report_blocks(report, sources, source_line)
    try:
        if file_format == "docx":
            return render_docx(blocks), "application/vnd.openxmlformats-officedocument.wordprocessingml.document"
        return render_pdf(blocks), "application/pdf"
    except ModuleNotFoundError as error:
        raise RuntimeError("Thiếu thư viện xuất báo cáo. Chạy python -m pip install -r requirements.txt.") from error
