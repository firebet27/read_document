"""Extract standalone documents into searchable local previews."""

from __future__ import annotations

from collections.abc import Iterator
from contextlib import ExitStack, closing
from pathlib import Path
import re
import unicodedata

from local_config import SITE


OFFICE_EXTENSIONS = {".pdf", ".docx", ".xlsx", ".xls", ".pptx"}

# These named folders mix technical manuals with administrative records.
MIXED_PLANNING_FOLDERS = set(SITE.get("mixed_folders", ["04 ranplan", "03 cellplanning"]))
TECHNICAL_FILES = SITE.get("planning_files", {})
NON_TECHNICAL = re.compile(
    r"\b(?:kiem ke|tai san|phieu yeu cau|mo ket noi|remote desktop|bien ban|bbbg|hop dong|"
    r"ho so thau|hsdt|hsmt|cham thau|dau thau|giao nhiem vu|gnv|phan bo|giao hang|"
    r"tiep nhan|invitation|invoice|contractor|letter of confirmation|laptop)\b"
)
TECHNICAL_TITLE = re.compile(
    r"\b(?:user manual|user guide|technical guide|reference manual|release notes|"
    r"huong dan (?:su dung|van hanh|cau hinh|phu song)|quy trinh (?:van hanh|ky thuat|quy hoach)|"
    r"quy dinh (?:vh|van hanh)|giai phap trien khai (?:he thong )?phu song|"
    r"network design|network planning|coverage simulation|ranplan.professional)\b"
)


def search_name(name: str) -> str:
    decomposed = unicodedata.normalize("NFKD", name.casefold().replace("đ", "d"))
    return "".join(char for char in decomposed if not unicodedata.combining(char))


def is_planning_document(vendor: str, source: Path, item: Path) -> bool:
    if source.name.casefold() not in MIXED_PLANNING_FOLDERS:
        return True
    name = search_name(item.name)
    if name in TECHNICAL_FILES.get(vendor, ()):
        return True
    stem = search_name(item.stem).replace("_", " ")
    if NON_TECHNICAL.search(stem):
        return False
    return bool(TECHNICAL_TITLE.search(stem))


def pdf_pages(path: Path, tessdata: Path | None) -> Iterator[tuple[str, str]]:
    from pypdf import PdfReader

    with path.open("rb") as stream, ExitStack() as stack:
        reader = PdfReader(stream)
        if reader.is_encrypted and not reader.decrypt(""):
            raise ValueError("PDF yêu cầu mật khẩu để đọc.")
        if not reader.pages:
            raise ValueError("PDF không có trang.")
        ocr = None
        rendered = None
        for number, page in enumerate(reader.pages, 1):
            try:
                body = (page.extract_text() or "").strip()
            except (ValueError, TypeError, KeyError, IndexError):
                body = ""
            # A spread can contain off-page text layers from neighboring spreads.
            if page.mediabox.width > page.mediabox.height and len(body) > 7000:
                from pypdfium2 import PdfDocument

                if rendered is None:
                    rendered = PdfDocument(path)
                    stack.callback(rendered.close)
                with closing(rendered[number - 1]) as pdf_page, closing(pdf_page.get_textpage()) as text_page:
                    visible = text_page.get_text_bounded().strip()
                if 1000 < len(visible) < len(body) / 2:
                    body = visible
            if tessdata and sum(char.isalpha() for char in body) < 40:
                if ocr is None:
                    from pypdfium2 import PdfDocument
                    from tesserocr import PyTessBaseAPI

                    if rendered is None:
                        rendered = PdfDocument(path)
                        stack.callback(rendered.close)
                    ocr = stack.enter_context(PyTessBaseAPI(path=str(tessdata), lang="vie+eng"))
                with ExitStack() as page_stack:
                    pdf_page = rendered[number - 1]
                    page_stack.callback(pdf_page.close)
                    width, height = pdf_page.get_size()
                    bitmap = pdf_page.render(scale=min(2.75, 3300 / max(1, width, height)), grayscale=True)
                    page_stack.callback(bitmap.close)
                    ocr.SetImage(bitmap.to_pil().convert("L"))
                    text = ocr.GetUTF8Text().strip()
                if len(text) > len(body):
                    body = text
            yield f"Trang {number}", body


def word_sections(path: Path) -> Iterator[tuple[str, str]]:
    from docx import Document
    from docx.table import Table

    heading = "Nội dung"
    lines = []
    for item in Document(path).iter_inner_content():
        if isinstance(item, Table):
            lines.extend("\t".join(cell.text for cell in row.cells) for row in item.rows)
        elif item.text.strip():
            if item.style and item.style.name.startswith(("Heading ", "Tiêu đề ")):
                if lines:
                    yield heading, "\n".join(lines)
                heading, lines = item.text.strip(), []
            else:
                lines.append(item.text.strip())
    if lines:
        yield heading, "\n".join(lines)


def sheet_rows(path: Path) -> Iterator[tuple[str, Iterator[tuple]]]:
    if path.suffix.lower() == ".xlsx":
        from openpyxl import load_workbook

        workbook = load_workbook(path, read_only=True, data_only=True)
        try:
            for sheet in workbook.worksheets:
                yield sheet.title, sheet.values
        finally:
            workbook.close()
    else:
        from xlrd import open_workbook

        workbook = open_workbook(str(path), on_demand=True)
        try:
            for sheet in workbook.sheets():
                yield sheet.name, (tuple(sheet.row_values(i)) for i in range(sheet.nrows))
        finally:
            workbook.release_resources()


def spreadsheet_sections(path: Path) -> Iterator[tuple[str, str]]:
    for name, rows in sheet_rows(path):
        lines = []
        start = 1
        has_content = False
        for number, row in enumerate(rows, 1):
            values = [str(value) if value is not None else "" for value in row]
            line = "\t".join(values).rstrip()
            if not line:
                continue
            if not lines:
                start = number
            lines.append(f"{number}\t{line}")
            has_content = True
            if len(lines) == 100:
                yield f"{name} · Dòng {start}–{number}", "\n".join(lines)
                lines = []
        if lines:
            yield f"{name} · Từ dòng {start}", "\n".join(lines)
        elif not has_content:
            yield name, ""

def slide_sections(path: Path) -> Iterator[tuple[str, str]]:
    from pptx import Presentation

    def lines(shapes):
        for shape in shapes:
            if shape.has_text_frame:
                yield shape.text.strip()
            elif shape.has_table:
                for row in shape.table.rows:
                    yield "\t".join(cell.text for cell in row.cells)
            elif hasattr(shape, "shapes"):
                yield from lines(shape.shapes)

    for number, slide in enumerate(Presentation(str(path)).slides, 1):
        yield f"Slide {number}", "\n".join(filter(None, lines(slide.shapes)))


def pdf_text_pages(path: Path, limit: int | None = None) -> Iterator[tuple[str, str]]:
    """Read the visible page area. Keep PDFium on a single worker thread."""
    from pypdfium2 import PdfDocument

    with closing(PdfDocument(path)) as pdf:
        for index in range(len(pdf) if limit is None else min(limit, len(pdf))):
            with closing(pdf[index]) as page, closing(page.get_textpage()) as text:
                yield f"Trang {index + 1}", text.get_text_bounded().replace("\r\n", "\n").strip()


def technical_pdf_pages(path: Path, tessdata: Path | None) -> Iterator[tuple[str, str]]:
    # Large technical manuals have a text layer. Use the existing OCR path for scans.
    try:
        pages = list(pdf_text_pages(path))
    except (ImportError, RuntimeError, ValueError):
        pages = []
    if pages and sum(len(body) >= 40 for _, body in pages) >= len(pages) * 0.65:
        yield from pages
    else:
        yield from pdf_pages(path, tessdata)
