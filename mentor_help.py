"""Prepare a read-only DocAtlas cache from Windows compiled HTML Help."""

from __future__ import annotations

import hashlib
import os
import subprocess
import tempfile
import zipfile
from pathlib import Path


HELP_ASSETS = {".htm", ".html", ".css", ".png", ".jpg", ".jpeg", ".gif", ".webp", ".ico"}


def help_archive(source: Path, cache_dir: Path, *, prepare: bool = False) -> Path:
    stat = source.stat()
    fingerprint = f"{source.resolve()}\0{stat.st_size}\0{stat.st_mtime_ns}"
    key = hashlib.sha256(fingerprint.encode("utf-8")).hexdigest()
    destination = cache_dir / f"{key}.zip"
    if destination.is_file():
        return destination
    if not prepare:
        raise FileNotFoundError("DocAtlas chưa tạo xong bản đọc CHM.")

    if os.name != "nt":
        raise ValueError("Đọc CHM cần Windows HTML Help.")
    html_help = Path(os.environ.get("WINDIR", r"C:\Windows")) / "hh.exe"
    if not html_help.is_file():
        raise ValueError("Không tìm thấy Windows HTML Help (hh.exe).")
    with source.open("rb") as stream:
        if stream.read(4) != b"ITSF":
            raise ValueError("Tệp không có định dạng CHM hợp lệ.")

    cache_dir.mkdir(parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory(prefix="mentor-", dir=cache_dir) as temp_dir:
        work = Path(temp_dir)
        extracted = work / "pages"
        extracted.mkdir()
        subprocess.run(
            [str(html_help), "-decompile", str(extracted), ".\\" + source.name],
            cwd=source.parent,
            timeout=60,
            check=True,
            creationflags=subprocess.CREATE_NO_WINDOW,
        )
        temp_archive = work / "help.zip"
        has_pages = False
        with zipfile.ZipFile(temp_archive, "w", compression=zipfile.ZIP_DEFLATED) as archive:
            for item in extracted.rglob("*"):
                suffix = item.suffix.lower()
                if suffix not in HELP_ASSETS or not item.is_file() or not item.resolve().is_relative_to(extracted):
                    continue
                archive.write(item, item.relative_to(extracted).as_posix())
                has_pages |= suffix in {".htm", ".html"}
        if not has_pages:
            raise ValueError("Windows HTML Help không trích xuất được chủ đề HTML từ gói này.")
        current = source.stat()
        if current.st_mtime_ns != stat.st_mtime_ns or current.st_size != stat.st_size:
            raise ValueError("Tệp CHM đã thay đổi trong khi lập chỉ mục. Hãy quét lại.")
        temp_archive.replace(destination)
    return destination
