"""Classify indexed pages and browse the document catalog by product and section."""

from __future__ import annotations

import re
import sqlite3
from collections import defaultdict
from typing import Any


SECTIONS = {
    "overview": "Tổng quan và kiến trúc",
    "features": "Tính năng và công nghệ",
    "configuration": "Cấu hình và triển khai",
    "parameters": "Tham số và mô hình dữ liệu",
    "operations": "Vận hành và quản trị",
    "data": "Thu thập và xử lý dữ liệu",
    "performance": "KPI và phân tích hiệu năng",
    "counters": "Bộ đếm và phép đo",
    "alarms": "Cảnh báo và xử lý sự cố",
    "hardware": "Phần cứng và đồng bộ",
    "backup": "Sao lưu và khôi phục",
    "security": "Bảo mật và phân quyền",
    "release": "Phát hành và tương thích",
    "design": "Quy hoạch và mô phỏng phủ sóng",
    "project": "Dự án và triển khai",
    "procurement": "Hồ sơ thầu và hợp đồng",
    "acceptance": "Nghiệm thu và bàn giao",
    "assets": "Kiểm kê và tài sản",
    "training": "Hướng dẫn và đào tạo",
    "reference": "Tài liệu tham chiếu",
}

# Match the source's metadata before relying on an individual page title.
ZTE_MANUALS = (
    ("alarms", r"alarm|fault management|troubleshooting"),
    ("counters", r"counter|measurement reference"),
    ("performance", r"performance indicator|kpi"),
    ("parameters", r"(?<![a-z])(?:lte)?mom(?![a-z])|(?:mo )?parameter reference|base station (?:mo )?parameter"),
    ("hardware", r"hardware|board reference|equipment installation"),
    ("features", r"feature (?:guide|description)|^5gnr[_ .]"),
)

TITLE_RULES = (
    ("release", r"release (?:notes?|information|description)|change history|revision history|compatibility|supported versions?"),
    ("backup", r"backup|restor(?:e|ing|ation)|rollback|disaster recover"),
    ("security", r"security|certificate|encryption|user roles?|access control|permissions?|authentication|authorization|credentials?"),
    ("alarms", r"alarms?|troubleshoot\w*|fault|failures?|diagnostic\w*"),
    ("parameters", r"managed objects?|mo parameter|parameter reference|data model|^(?:class|enum|struct|derivedDataType)(?=\s)"),
    ("counters", r"counters?|measurement reference|^c\d{7,}"),
    ("performance", r"kpi|performance|throughput|histogram|statistic\w*|quality of service|availability report"),
    ("data", r"data collection|collecting|data import|log processing|importing|exporting data"),
    ("hardware", r"hardware|radio unit|boards?|synchroni[sz]\w*|antenna\w*|cpri|ptp|gnss|rack|cabinet"),
    ("configuration", r"configur\w*|set(?:ting)? up|installation|deploy\w*|commission\w*|provision\w*|preparation|integration"),
    ("operations", r"administrat\w*|managing|operation\w*|mainten\w*|upgrad\w*|monitor\w*|schedul\w*|server|cluster"),
    ("features", r"features?|carrier aggregation|mimo|beamform\w*|beam management|slicing|spectrum sharing|energy saving|positioning|mobility|dual connectivity|singleran"),
    ("overview", r"overview|introduction|architecture|concepts?|getting started|system description|functional description"),
)

TITLE_PATTERNS = tuple(
    (section, re.compile(r"(?<!\w)(?:" + pattern + r")(?!\w)", re.I))
    for section, pattern in TITLE_RULES
)
ZTE_PATTERNS = tuple((section, re.compile(pattern, re.I)) for section, pattern in ZTE_MANUALS)

PLANNING_RULES = (
    ("design", r"giải pháp triển khai (?:hệ thống )?phủ sóng|hướng dẫn phủ sóng"),
    ("assets", r"tài sản|kiểm kê|asset|thanh lý"),
    ("acceptance", r"\batp\b|\bbbg\b|bàn giao|nghiệm thu|tiếp nhận thiết bị|giao hàng"),
    ("procurement", r"hồ sơ thầu|\bhsmt\b|\bhsdt\b|hợp đồng|đấu thầu|chấm thầu|mở thầu|contract"),
    ("project", r"giao nhiệm vụ|triển khai|thuyết minh|dự án|đầu tư"),
    ("operations", r"vận hành|quản trị|di dời|di chuyển|mở kết nối|quy định vh|\bquan tri\b"),
    ("training", r"đào tạo|user manual|user guide|hướng dẫn sử dụng"),
    ("design", r"phủ sóng|quy hoạch|cell planning|mô phỏng|simulation|network design|ranplan.professional"),
)
PLANNING_PATTERNS = tuple((section, re.compile(pattern, re.I)) for section, pattern in PLANNING_RULES)
PLANNING_VENDORS = {"ranplan", "cellplanning"}


def classify_section(vendor: str, title: str, entry: str, body_start: str = "") -> str:
    if vendor == "mentor" and re.search(r"training|đào tạo|agenda", title.replace("_", " "), re.I):
        return "training"
    if vendor == "zte":
        parts = entry.split("/")
        manual = parts[2] if len(parts) > 3 and parts[1] == "pkg" else parts[1] if len(parts) > 2 else ""
        for section, pattern in ZTE_PATTERNS:
            if pattern.search(manual):
                return section
    if vendor in PLANNING_VENDORS:
        for section, pattern in PLANNING_PATTERNS:
            if pattern.search(title.replace("_", " ")):
                return section
    # PDF page titles repeat the file title. Prefer the heading text on the current page.
    candidates = (body_start[:650], title) if vendor == "huawei" or vendor in PLANNING_VENDORS else (title,)
    for candidate in candidates:
        for section, pattern in TITLE_PATTERNS:
            if pattern.search(candidate):
                return section
    return "reference"


def backfill_catalog(db: sqlite3.Connection) -> None:
    db.execute(
        """CREATE TABLE IF NOT EXISTS page_catalog (
               page_id INTEGER PRIMARY KEY REFERENCES pages(id) ON DELETE CASCADE,
               section TEXT NOT NULL
           )"""
    )
    db.execute("CREATE INDEX IF NOT EXISTS idx_catalog_section ON page_catalog(section)")
    revision = 1
    previous_revision = db.execute("PRAGMA user_version").fetchone()[0]
    if previous_revision < revision:
        db.execute("DELETE FROM page_catalog")
    elif db.execute("SELECT (SELECT count(*) FROM pages) = (SELECT count(*) FROM page_catalog)").fetchone()[0]:
        # page_id is unique and references pages with ON DELETE CASCADE.
        return
    last_id = 0
    while rows := db.execute(
        """SELECT p.id, p.title, p.entry_name, v.slug,
                  CASE WHEN v.slug IN ('huawei', 'ranplan', 'cellplanning') THEN substr(p.body, 1, 650) ELSE '' END AS body_start
           FROM pages p JOIN packages pk ON pk.id=p.package_id JOIN vendors v ON v.id=pk.vendor_id
           LEFT JOIN page_catalog c ON c.page_id=p.id
           WHERE p.id>? AND c.page_id IS NULL ORDER BY p.id LIMIT 2000""",
        (last_id,),
    ).fetchall():
        db.executemany(
            "INSERT INTO page_catalog(page_id, section) VALUES (?, ?)",
            [(row["id"], classify_section(row["slug"], row["title"], row["entry_name"], row["body_start"])) for row in rows],
        )
        last_id = rows[-1]["id"]
    if previous_revision < revision:
        db.execute(f"PRAGMA user_version = {revision}")


def catalog_tree(db: sqlite3.Connection, vendor: str) -> list[dict[str, Any]]:
    # Đếm bằng chỉ mục hẹp rồi trừ trang rỗng. Tính length(body) cho từng trang mất hơn 4 giây với 142.000 trang.
    rows = db.execute(
        """WITH counted AS MATERIALIZED (
               SELECT p.package_id, c.section, count(*) total, count(a.page_id) ai_read, max(a.last_read_at) last_ai_read
               FROM pages p INDEXED BY idx_pages_package JOIN page_catalog c ON c.page_id=p.id
               LEFT JOIN ai_page_reads a ON a.page_id=p.id
               WHERE p.package_id IN (
                   SELECT pk.id FROM packages pk JOIN vendors v ON v.id=pk.vendor_id
                   WHERE pk.status='ready' AND (?='all' OR v.slug=?)
               )
               GROUP BY p.package_id, c.section
           ), blank AS MATERIALIZED (
               SELECT p.package_id, c.section, count(*) total
               FROM packages pk CROSS JOIN pages p INDEXED BY idx_pages_outline
                 ON p.package_id=pk.id AND length(p.body)=0
               JOIN page_catalog c ON c.page_id=p.id
               WHERE pk.status='ready' GROUP BY p.package_id, c.section
           )
           SELECT v.slug vendor, pk.product, pk.id package_id, pk.title package_title, pk.version,
                  n.section, n.total, n.ai_read, n.total-coalesce(b.total, 0) readable, n.last_ai_read
           FROM counted n JOIN packages pk ON pk.id=n.package_id JOIN vendors v ON v.id=pk.vendor_id
           LEFT JOIN blank b ON b.package_id=n.package_id AND b.section=n.section
           ORDER BY v.name, pk.product, pk.modified_at DESC, pk.id DESC, n.section""",
        (vendor, vendor),
    )
    groups = defaultdict(list)
    for row in rows:
        groups[(row["vendor"], row["product"])].append(row)
    products = []
    for (slug, product), parts in groups.items():
        by_section = defaultdict(list)
        readable = defaultdict(int)
        last_read = {}
        for row in parts:
            key = row["section"]
            readable[key] += row["readable"]
            if (row["last_ai_read"] or "") > last_read.get(key, ""):
                last_read[key] = row["last_ai_read"]
            by_section[key].append({
                "id": row["package_id"], "title": row["package_title"], "version": row["version"],
                "total": row["total"], "ai_read": row["ai_read"],
            })
        sections = [
            {"id": section, "label": label, "total": sum(item["total"] for item in packages),
             "readable": readable[section], "last_ai_read": last_read.get(section),
             "ai_read": sum(item["ai_read"] for item in packages), "packages": packages}
            for section, label in SECTIONS.items()
            if (packages := by_section.get(section))
        ]
        products.append({"vendor": slug, "product": product, "total": sum(row["total"] for row in parts), "sections": sections})
    return products


def catalog_scope(vendor: str, product: str, section: str, package_id: int | None) -> tuple[str, list[Any]]:
    if not vendor or vendor == "all" or not product or section not in SECTIONS:
        raise ValueError("Chọn vendor, dòng sản phẩm và một mục trong chỉ mục.")
    where = "v.slug=? AND pk.product=? AND c.section=? AND pk.status='ready'"
    values: list[Any] = [vendor, product, section]
    if package_id is not None:
        where += " AND pk.id=?"
        values.append(package_id)
    return where, values


CATALOG_JOINS = """JOIN page_catalog c ON c.page_id=p.id
                   JOIN packages pk ON pk.id=p.package_id JOIN vendors v ON v.id=pk.vendor_id"""


def catalog_pages(
    db: sqlite3.Connection, scope: tuple[str, list[Any]], expression: str, offset: int, limit: int
) -> dict[str, Any]:
    where, params = scope
    tables = "pages p " + CATALOG_JOINS
    if expression:
        tables = "pages_fts CROSS JOIN pages p ON p.id=pages_fts.rowid " + CATALOG_JOINS
        where = "pages_fts MATCH ? AND " + where
        params = [expression, *params]
    rank = "bm25(pages_fts, 6.0, 4.0, 1.0)" if expression else "-pk.modified_at"
    order = "sort_key, id" if expression else "sort_key, package_id DESC, id"
    total = db.execute(f"SELECT count(*) FROM {tables} WHERE {where}", params).fetchone()[0]
    rows = db.execute(
        f"""WITH selected AS MATERIALIZED (
                SELECT p.id AS id, pk.id AS package_id, {rank} AS sort_key
                FROM {tables} WHERE {where} ORDER BY {order} LIMIT ? OFFSET ?
            )
            SELECT p.id, p.entry_name, p.title, p.docno, p.revision, pk.id package_id,
                   pk.title package_title, pk.version, substr(p.body, 1, 260) excerpt
            FROM selected CROSS JOIN pages p ON p.id=selected.id
            CROSS JOIN packages pk ON pk.id=selected.package_id
            ORDER BY selected.sort_key, {"p.id" if expression else "pk.id DESC, p.id"}""",
        (*params, limit, offset),
    )
    return {"total": total, "items": [dict(row) for row in rows]}
