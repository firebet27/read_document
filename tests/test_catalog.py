"""Số trang đọc được của từng mục không được tính trang rỗng."""
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

import server
from document_catalog import backfill_catalog, catalog_tree


class CatalogTest(unittest.TestCase):
    def test_readable_excludes_blank_pages(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        root = Path(tmp.name)
        data = patch.multiple(server, DATA_DIR=root, DB_PATH=root / "test.db")
        data.start()
        self.addCleanup(data.stop)
        server.initialize_database()
        source = server.get_or_create_source(root, "ericsson")
        with server.db_connect() as db:
            db.execute(
                """INSERT INTO packages(id, source_id, vendor_id, path, filename, title, product, status, updated_at)
                   SELECT 1, ?, id, 'a.alx', 'a.alx', 'Demo', 'NR 5G', 'ready', 'today' FROM vendors WHERE slug='ericsson'""",
                (source,),
            )
            db.executemany(
                "INSERT INTO pages(id, package_id, entry_name, title, body) VALUES (?, 1, ?, 'Alarm list', ?)",
                [(1, "a.html", "text"), (2, "b.html", ""), (3, "c.html", "more text")],
            )
            backfill_catalog(db)
            db.execute("INSERT INTO ai_page_reads(page_id, last_read_at) VALUES (1, '2026-12-27')")
            for vendor in ("all", "ericsson"):
                (product,) = catalog_tree(db, vendor)
                (section,) = product["sections"]
                self.assertEqual((section["total"], section["readable"], section["ai_read"]), (3, 2, 1))
                self.assertEqual(section["last_ai_read"], "2026-12-27")
            self.assertEqual(catalog_tree(db, "zte"), [])


if __name__ == "__main__":
    unittest.main()
