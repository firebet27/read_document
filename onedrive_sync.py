"""One-way, local OneDrive import for DocAtlas. No source writes or mirroring deletes."""
from __future__ import annotations

import argparse
from collections import defaultdict
from contextlib import closing
from datetime import datetime, timezone
import hashlib
import json
import os
from pathlib import Path
import re
import shutil
import sqlite3
import tempfile
from xml.etree import ElementTree
import time
import zipfile

from local_config import SITE, ONEDRIVE
from alex_import import category_for, clean_filename, read_metadata
from office_documents import NON_TECHNICAL, TECHNICAL_FILES, search_name, pdf_text_pages, slide_sections, word_sections

DATA = Path(__file__).resolve().parent / ".docatlas" / "onedrive"
SOURCE = ONEDRIVE
LIBRARY = Path(os.getenv("DOCATLAS_LIBRARY_ROOT", "F:/Library"))
VENDORS = {"ericsson": "Ericsson_Alex", "zte": "ZTE_Alex", "huawei": "Huawei",
           "mentor": "Mentor", "ranplan": "RanPlan", "cellplanning": "CellPlanning"}
# Only these subtrees of the company drive, plus vendor-labelled files at its root.
SOURCES = {
    **{folder: vendor for vendor, folder in VENDORS.items()},
    **{"Project_" + name: name.lower() for name in ("Mentor", "Ericsson", "ZTE", "Huawei")},
    "Ericsson": "ericsson", "ZTE": "zte", "Cell Planning": "cellplanning", "DocAtlas": "",
    "03 CellPlanning": "cellplanning", "04 RanPlan": "ranplan",
    **SITE.get("sources", {}),
}
EXTENSIONS = {".pdf", ".docx", ".pptx", ".alx", ".elxl", ".zed", ".chm"}
SKIP_DIRS = {"node_modules", "dist", "build", "credentials", "invoice", "backup", "temp",
             *SITE.get("skip_dirs", ())}
REJECT = re.compile(
    r"\b(?:bao gia|bang gia|don gia|bao lanh|bldt|hsdt|hoso|thanh toan|du toan|thue bao|de nghi|"
    r"phieu|to trinh|ttr|cong van|ke hoach|phan cong|kiem ke|phe duyet|quyet dinh|quyet toan|"
    r"giao viec|cv gui|ban giao|cong no|thu moi|bien nhan|danh sach|hop giao ban|du thao|draft|"
    r"thanh lap|thong bao|giai ngan|chi phi|giay phep|bao cao tien do|ho so|du thau|nghi quyet|"
    r"tuyen dung|bang luong|mat khau|tai khoan|password|credential|confidentiality agreement|"
    r"invoice|payment|price list|commercial|financial|contract|quotation|bidder|purchase order|"
    r"tender|meeting minutes|agenda meeting|timesheet|license key|resume|certificate of|"
    r"vb gui|ban hanh thiet ke|solution summary|resize|template|form mau|copy of contract|bb hop|bb mo|signed|proposal|marketing|pricelist|boq)\b")
DOC = re.compile(
    r"\b(?:manual|handbook|guide(?:line)?s?|tutorial|training|trainning|specifications?|"
    r"user reference|release notes?|what s new|whats new|compatibility|supported features|"
    r"required data inputs|product description|technical description|technical reference|"
    r"protocols? and procedures?|general functionality|advanced functionality|"
    r"network design|solution|deployment guide|configuration|troubleshooting|"
    r"white paper|whitepaper|feature description|chuyen giao|huong dan|dao tao|"
    r"tai lieu ky thuat|tai lieu van hanh|quy trinh van hanh|quy trinh ky thuat|"
    r"quy dinh vh|quy trinh quy hoach|thiet ke mang|thiet ke hld|cau hinh|"
    r"giai phap trien khai|hld|lld|high level design|low level design|"
    r"network analysis|workload analysis|quantitative comparison|power saving features|"
    r"optimization|model import|network analysis wizard|mentor workspace|mentor introduction|"
    r"5g mobility|5g overview|slicing test setup|policy scheme|nr ran base|5g sa ericsson)\b")
DOMAIN = re.compile(
    r"\b(?:mentor|teoco|aircom|ranplan|cell ?plann?ing|ericsson|huawei|zte|enm|eniq|"
    r"ran|enodeb|gnodeb|radio|4g|5g|lte|nr|wcdma|gsm|baseband|pci|rsi|kpi|ibs|"
    r"network|mobility|qos|cellular|wireless|microwave|spectrum|mimo|beamforming|"
    r"oss|umts|antenna|phu song|vo tuyen|mang di dong|tram goc|synchronization)\b")
ADMIN_COVER = re.compile(r"\b(?:cong hoa xa hoi chu nghia viet nam.{0,150}(?:kinh gui|quyet dinh|can cu)|"
                         r"chuyen vien lam to trinh|danh muc tai lieu stt|noi dung hien dang trien khai|so v v xay dung|bien ban (?:ban giao|nghiem thu|hop)|hop dong so|invoice no|"
                         r"bang gia chi tiet|bao lanh du thau|thu du thau|purchase order no|de nghi thanh toan)\b")



def norm(value):
    return re.sub(r"[^a-z0-9]+", " ", search_name(value)).strip()


def vendor_for(text):
    if re.search(r"\b(?:mentor|teoco)\b", text):
        return "mentor"
    if re.search(r"\branplan\b", text):
        return "ranplan"
    if re.search(r"\bcell ?plann?ing\b", text):
        return "cellplanning"
    matches = [v for v in ("ericsson", "zte", "huawei") if re.search(r"\b" + v + r"\b", text)]
    if not matches and re.search(r"\b(?:enm|eniq|ipm ?101 ?41)\b", text):
        return "ericsson"
    return matches[0] if len(matches) == 1 else ""


def subject(vendor, title):
    def match(pattern):
        return re.search(pattern, title)
    if vendor == "mentor":
        if match("server admin"): return "01 - Server Admin"
        if match("nsa nr|nr nsa"): return "02 - Đào tạo NSA-NR"
        if match("required data|data inputs|import specification"): return "04 - Dữ liệu đầu vào"
        if match("release notes|whats new|what s new|compatibility|supported features"): return "05 - Phiên bản và tương thích"
        if match("hld|lld|workload|comparison|architecture"): return "06 - Kiến trúc và hiệu năng"
        if match("training|dao tao|optimization|network analysis|model import|workspace|introduction"): return "03 - Đào tạo và tối ưu"
        return "07 - Hướng dẫn Ultima Mentor"
    if vendor == "ranplan":
        if match(r"\batp\b|nghiem thu") or any(n in title for n in SITE.get("atp_numbers", ())): return "04 - Đo kiểm và nghiệm thu ATP"
        if match("indoor|ibs|phu song"): return "03 - Phủ sóng Indoor và IBS"
        if match("design|professional|simulation|thiet ke|mo phong"): return "02 - Thiết kế và mô phỏng"
        return "01 - Hướng dẫn sử dụng"
    if vendor == "cellplanning":
        if match("thiet ke|quy hoach|network design"): return "02 - Quy hoạch và thiết kế"
        if match("training|dao tao"): return "03 - Đào tạo"
        return "01 - Vận hành và quản trị"
    if vendor == "ericsson":
        if match(r"\beniq\b|network iq"): return "01 - ENIQ và phân tích mạng"
        if match(r"\benm\b|network manager"): return "02 - Quản lý mạng ENM"
        if match("backup|ombs"): return "03 - Sao lưu và khôi phục OMBS"
        if match("synchroni|dong bo|mimo|antenna"): return "04 - Vô tuyến và đồng bộ"
        if match("baseband"): return "05 - Baseband"
        if match("wcdma|3g"): return "06 - WCDMA 3G"
        if match(r"\b(5g|nr)\b"): return "08 - NR 5G"
        if match(r"\b(4g|lte)\b"): return "07 - LTE 4G"
        if match("release notes"): return "09 - Thông tin phát hành"
        return "12 - Giải pháp vô tuyến"
    if vendor == "zte":
        if match("nb iot|nbiot"): return "05 - NB-IoT"
        if match("maintenance|troubleshoot"): return "04 - Bảo trì"
        if match("hardware"): return "03 - Phần cứng"
        if match("feature"): return "02 - Tính năng LTE và NR"
        if match(r"\b(lte|uniran)\b"): return "01 - LTE và UniRAN"
        if match(r"\b(5g|nr[0-9]*|slic(?:e|ing))"): return "06 - NR 5G"
        return "07 - Giải pháp vô tuyến"
    if match("microwave|viba"): return "01 - Truyền dẫn viba"
    if match(r"\b(5g|nr)\b"): return "02 - NR 5G"
    if match(r"\b(lte|4g)\b"): return "03 - LTE 4G"
    return "04 - Giải pháp vô tuyến"


def preview(file):
    from itertools import islice
    suffix = file.suffix.lower()
    if suffix == ".pdf":
        pages = pdf_text_pages(file, 3)
    else:
        with zipfile.ZipFile(file) as package:
            if any(x.filename.lower().endswith("vbaproject.bin") for x in package.infolist()):
                return ""
        pages = slide_sections(file) if suffix == ".pptx" else word_sections(file)
    with closing(pages):
        return norm(" ".join(body[:3500] for _, body in islice(pages, 4)))


def classify(file, source, hint):
    suffix = file.suffix.lower()
    title = norm(file.stem)
    if (not title or REJECT.search(title) or NON_TECHNICAL.search(title)
            or any(term in title for term in SITE.get("ignore_terms", ()))):
        return None
    if suffix in (".alx", ".elxl"):
        meta = read_metadata(file)
        name = clean_filename(meta.title.replace("_", " "))[:125]
        doc = clean_filename(re.sub("^EN/", "", meta.document, flags=re.I))[:48]
        return "ericsson", category_for(meta), f"{name} [{doc} {clean_filename(meta.revision)[:24]}].alx"
    if suffix == ".zed":
        with zipfile.ZipFile(file) as archive:
            if not any(s.lower().startswith("documents/") and s.lower().endswith((".htm", ".html")) for s in archive.namelist()):
                return None
        return "zte", subject("zte", title), file.name
    if suffix == ".chm":
        if "mentor" not in title or not re.search("help|admin|guide", title):
            return None
        with file.open("rb") as stream:
            if stream.read(4) != b"ITSF": return None
        return "mentor", subject("mentor", title), file.name
    known = search_name(file.name) in TECHNICAL_FILES.get(hint, ())
    if not (DOC.search(title) or known):
        return None
    context = norm(str(file.parent.relative_to(source)))
    family = hint or vendor_for(context)
    text = preview(file)
    if not known and (not text or ADMIN_COVER.search(text[:800])):
        return None
    vendor = vendor_for(title) or family or vendor_for(text[:1800])
    if not family and not vendor_for(title) and not DOMAIN.search(title) and not DOMAIN.search(text[:180]):
        return None
    if family == "mentor" and ("mentor" in text or "mentor" in title):
        vendor = "mentor"
    if vendor == "ericsson" and re.search(r"\b(?:nokia|zte|huawei)\b",text[:140]) and "ericsson" not in title + text[:140]:
        return None
    if not vendor or (not known and not DOMAIN.search(text)):
        return None
    # Generic titles require additional technical evidence from the actual pages.
    if not known and not (DOMAIN.search(title) or DOC.search(text) or re.search(r"\b(?:pci|rsi|kpi|cell|lte|nr|5g|ran|radio)\b",text)):
        return None
    topic = title if DOMAIN.search(title) else title + " " + text[:120]
    if title == "guideline" and text.startswith("nr sa network slicing guideline"):
        return vendor, "08 - NR 5G", "NR SA Network Slicing Guideline.pdf"
    return vendor, subject(vendor, topic), file.name


def stamp(path):
    st = path.stat()
    return (st.st_size, st.st_mtime_ns, st.st_ino)


def digest(path):
    with path.open("rb") as stream:
        return hashlib.file_digest(stream, "sha256").hexdigest()


def files(root, errors, source=False):
    def onerror(error):
        errors.append(str(error))
    for parent, dirs, names in os.walk(root, onerror=onerror):
        folder = Path(parent)
        dirs[:] = [name for name in dirs if not name.startswith((".", "~"))
                   and (not source or search_name(name) not in SKIP_DIRS)
                   and not (folder / name).is_symlink()
                   and not getattr(folder / name, "is_junction", lambda: False)()]
        for name in names:
            f = folder / name
            if not name.startswith(("~", ".")) and f.suffix.lower() in EXTENSIONS and not f.is_symlink():
                yield f


def candidates(source, errors):
    for f in source.iterdir():
        if f.is_symlink() or getattr(f, "is_junction", lambda: False)():
            continue
        if f.is_file() and f.suffix.lower() in EXTENSIONS and not f.name.startswith(("~", ".")):
            yield f, ""
        elif f.name in SOURCES and f.is_dir():
            for item in files(f, errors, source=True):
                yield item, SOURCES[f.name]


def word_fingerprint(path):
    """Ignore Word metadata, but retain image identity for diagrams."""
    with zipfile.ZipFile(path) as doc:
        xml = ElementTree.fromstring(doc.read("word/document.xml"))
        text = " ".join(" ".join(t.text or "" for t in xml.iter() if t.tag.endswith("}t")).split())
        if len(text) < 800:
            return None
        media = sorted((i.CRC, i.file_size) for i in doc.infolist() if i.filename.startswith("word/media/"))
        return hashlib.sha256((text + repr(media)).encode()).hexdigest()


def publish(file, dest, expected, signature):
    dest.parent.mkdir(parents=True, exist_ok=True)
    if shutil.disk_usage(dest.parent).free < signature[0] + 1024**3:
        raise OSError("Ổ đích còn ít dung lượng")
    with tempfile.NamedTemporaryFile(dir=dest.parent, prefix=".docatlas-", suffix=".part", delete=False) as tmp:
        temp = Path(tmp.name)
    try:
        shutil.copyfile(file, temp)
        if digest(temp) != expected or stamp(file) != signature:
            raise OSError("Tệp đang thay đổi, thử lại ở lượt sau")
        os.utime(temp, ns=(time.time_ns(), signature[1]))
        if os.name == "nt":
            temp.rename(dest)  # Refuses to replace an existing name on Windows.
        else:
            dest.hardlink_to(temp)
    finally:
        temp.unlink(missing_ok=True)


def save_json(path, value):
    tmp = path.with_suffix(".tmp")
    tmp.write_text(json.dumps(value, ensure_ascii=False, indent=2), encoding="utf-8")
    tmp.replace(path)


def now():
    return datetime.now(timezone.utc).isoformat(timespec="seconds")


def sync(source=SOURCE, library=LIBRARY, data=DATA, *, dry=False, min_age=60):
    source, library, data = source.resolve(), library.resolve(), data.resolve()
    if not source.is_dir() or not library.is_dir() or source.is_relative_to(library) or library.is_relative_to(source):
        raise OSError("Kiểm tra đường dẫn OneDrive và thư viện")
    data.mkdir(parents=True, exist_ok=True)
    roots = {v: (library / name).resolve() for v, name in VENDORS.items()}
    for vendor, root in roots.items():
        if root.parent != library and not (vendor == "ericsson" and root == Path("F:/Alex").resolve()):
            raise ValueError("Sai thư mục đích " + str(root))
    errors, changes, locked = [], [], []
    stats = dict(added=0, existing=0, excluded=0, waiting=0, errors=0, last_added=None)
    with closing(sqlite3.connect(data / "sync.db", timeout=1)) as db, db:
        db.execute("CREATE TABLE IF NOT EXISTS cache(path TEXT PRIMARY KEY, signature TEXT, sha TEXT, decision TEXT)")
        db.execute("CREATE TABLE IF NOT EXISTS imports(sha TEXT PRIMARY KEY, imported TEXT, src TEXT, dst TEXT)")
        db.execute("BEGIN IMMEDIATE")
        # A rule revision invalidates categorization but keeps destination digests.
        if db.execute("PRAGMA user_version").fetchone()[0] != 2:
            db.execute("DELETE FROM cache WHERE decision IS NOT NULL")
            db.execute("PRAGMA user_version=2")
        by_size = defaultdict(list)
        for root in roots.values():
            if not root.is_dir(): continue
            for f in files(root, errors):
                by_size[f.stat().st_size].append(f)
        if errors:
            raise OSError("Không đọc đủ thư viện để đối chiếu tệp trùng")
        def cached_hash(path):
            sig = str(stamp(path))
            row = db.execute("SELECT sha FROM cache WHERE path=? AND signature=?", (str(path), sig)).fetchone()
            if row and row[0]: return row[0]
            sha = digest(path)
            db.execute("INSERT OR REPLACE INTO cache VALUES (?,?,?,NULL)", (str(path), sig, sha))
            return sha

        word_seen = set()
        for paths in by_size.values():
            for local in paths:
                if local.suffix.lower() == ".docx":
                    try:
                        word_seen.add(word_fingerprint(local))
                    except (OSError, KeyError, zipfile.BadZipFile, ElementTree.ParseError):
                        pass
        planned = set()
        names = set()
        for file, hint in candidates(source, errors):
            try:
                if not file.resolve().is_relative_to(source): continue
                sig = stamp(file)
                if sig[0] == 0 or time.time_ns() - sig[1] < min_age * 10**9:
                    stats["waiting"] += 1
                    continue
                key = str(file)
                row = db.execute("SELECT sha,decision FROM cache WHERE path=? AND signature=?", (key, str(sig))).fetchone()
                if row and row[1]:
                    sha, decision = row[0], json.loads(row[1])
                else:
                    decision = classify(file, source, hint)
                    sha = cached_hash(file) if decision else ""
                    if stamp(file) != sig:
                        stats["waiting"] += 1
                        continue
                    db.execute("INSERT OR REPLACE INTO cache VALUES (?,?,?,?)", (key, str(sig), sha, json.dumps(decision)))
                if not decision:
                    stats["excluded"] += 1
                    continue
                vendor, folder, name = decision
                if sha in planned or any(cached_hash(f) == sha for f in by_size[sig[0]]):
                    stats["existing"] += 1
                    continue
                fingerprint = word_fingerprint(file) if file.suffix.lower() == ".docx" else None
                if fingerprint and fingerprint in word_seen:
                    stats["existing"] += 1
                    continue
                directory = roots[vendor] / folder
                if directory.resolve().parent != roots[vendor] or Path(name).name != name:
                    raise ValueError("Thư mục đích không hợp lệ")
                target = directory / name
                if target.exists() or target in names:
                    target = target.with_name(target.stem + " [" + sha[:12] + "]" + target.suffix)
                if target.exists() or target in names: raise FileExistsError(str(target))
                if not dry:
                    publish(file, target, sha, sig)
                    db.execute("INSERT OR REPLACE INTO imports VALUES (?,?,?,?)", (sha, now(), key, str(target)))
                    db.execute("INSERT OR REPLACE INTO cache VALUES (?,?,?,NULL)", (str(target), str(stamp(target)), sha))
                if fingerprint: word_seen.add(fingerprint)
                planned.add(sha)
                names.add(target)
                changes.append(str(target))
                stats["added"] += 1
            except Exception as exc:
                if "password" in str(exc).lower():
                    stats["excluded"] += 1
                    locked.append(file.name)
                    continue
                errors.append(f"{file}: {type(exc).__name__} {exc}")
        stats.update(finished=now(), errors=len(errors), last_added=db.execute("SELECT max(imported) FROM imports").fetchone()[0])
        save_json(data / ("preview.json" if dry else "status.json"), {**stats, "files": changes, "issues": errors, "locked": locked})
        return stats


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--dry-run", action="store_true")
    args = parser.parse_args()
    try:
        status = sync(dry=args.dry_run)
        if os.sys.stdout: print(json.dumps(status))
        return int(bool(status["errors"]))
    except Exception as exc:
        DATA.mkdir(parents=True, exist_ok=True)
        if not args.dry_run and not (isinstance(exc, sqlite3.OperationalError) and "locked" in str(exc)):
            save_json(DATA / "status.json", dict(finished=now(), added=0, existing=0, excluded=0,
                      waiting=0, errors=1, last_added=None, issues=[str(exc)]))
        if os.sys.stderr: print(exc, file=os.sys.stderr)
        return 1


if __name__ == "__main__":
    raise SystemExit(main())
