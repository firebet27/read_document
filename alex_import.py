"""Read Ericsson package metadata and file dropped ELXL archives."""

from __future__ import annotations

import os
import re
import zipfile
from dataclasses import dataclass
from pathlib import Path
from stat import FILE_ATTRIBUTE_REPARSE_POINT


@dataclass(frozen=True)
class AlexMetadata:
    title: str
    document: str
    revision: str


def read_metadata(path: Path) -> AlexMetadata:
    with zipfile.ZipFile(path) as archive:
        members = [
            item for item in archive.infolist()
            if Path(item.filename).name.lower().endswith("_libinf.txt")
        ]
        if len(members) != 1:
            raise ValueError("Không tìm thấy metadata thư viện Ericsson duy nhất.")
        with archive.open(members[0]) as stream:
            content = stream.read(65536).decode("utf-8-sig", errors="replace")
    values = dict(re.findall(r'^(lti|lid|lrs):[ \t]*"([^"\r\n]+)"', content, re.MULTILINE))
    title = values.get("lti", "").strip()
    document = values.get("lid", "").strip()
    revision = values.get("lrs", "").strip()
    if not title or not re.search(r"\bLZN\s*\d", document, re.IGNORECASE) or not revision:
        raise ValueError("Metadata thiếu tên, mã LZN hoặc revision.")
    return AlexMetadata(title, document, revision)


def category_for(metadata: AlexMetadata) -> str:
    title = metadata.title.casefold()
    document = re.sub(r"\D", "", metadata.document)
    if "eniq" in title or "network iq" in title or "network analytics" in title:
        return "01 - ENIQ và phân tích mạng"
    if re.search(r"\benm\b", title) or "network manager" in title:
        return "02 - Quản lý mạng ENM"
    if "ombs" in title or "backup solution" in title:
        return "03 - Sao lưu và khôi phục OMBS"
    if document.startswith("7931082") or "release information" in title:
        return "09 - Thông tin phát hành"
    if document.startswith("7931020") or "baseband" in title:
        return "05 - Baseband"
    if document.startswith("7330025") or "wcdma" in title:
        return "06 - WCDMA 3G"
    if document.startswith("7931071") or re.search(r"\bnr ran\b|\b5g\b|\bai ran\b", title):
        return "08 - NR 5G"
    if document.startswith("7931040") or re.search(r"\blte\b|\b4g\b", title):
        return "07 - LTE 4G"
    if document.startswith("7604") or re.search(r"\bradio\b|\bran compute\b|synchroni[sz]", title):
        return "04 - Vô tuyến và đồng bộ"
    return "11 - Khác"


def clean_filename(text: str) -> str:
    text = re.sub(r'[<>:"/\\|?*\x00-\x1f]', "-", text)
    return re.sub(r"\s+", " ", text).strip(" .-")


def organize_elxl(path: Path, root: Path, signature: tuple[int, int]) -> Path:
    metadata = read_metadata(path)
    stat = path.stat()
    if (stat.st_size, stat.st_mtime_ns) != signature:
        raise OSError("Tệp vẫn đang được chép.")
    document = clean_filename(re.sub(r"^EN/", "", metadata.document, flags=re.IGNORECASE))
    suffix = f" [{document[:48]} {clean_filename(metadata.revision)[:24]}].alx"
    title = clean_filename(metadata.title.replace("_", " "))[:130].rstrip(" .") or "Ericsson"
    directory = root / category_for(metadata)
    directory.mkdir(exist_ok=True)
    attributes = getattr(directory.lstat(), "st_file_attributes", 0)
    if attributes & FILE_ATTRIBUTE_REPARSE_POINT or directory.is_symlink() or directory.resolve().parent != root:
        raise ValueError("Thư mục phân loại phải nằm trực tiếp trong nguồn Alex.")
    destination = directory / (title + suffix)
    # Windows rename refuses to overwrite. On other systems, use an exclusive
    # hard link so an existing package stays untouched there as well.
    if os.name == "nt":
        path.rename(destination)
    else:
        try:
            destination.hardlink_to(path)
        except FileExistsError:
            if not destination.samefile(path):
                raise
        path.unlink()
    return destination
