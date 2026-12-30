"""Regression tests using a temporary library without touching user data."""
import tempfile
import unittest
import zipfile
from pathlib import Path
from unittest.mock import patch

import server


class DashboardTest(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        root = Path(tmp.name)
        data = patch.multiple(server, DATA_DIR=root, DB_PATH=root / "test.db")
        data.start()
        self.addCleanup(data.stop)
        server.initialize_database()
        path = root / "example.alx"
        with zipfile.ZipFile(path, "w") as archive:
            archive.writestr("a.html", "<title>LTE Handover</title><p>Feature settings</p>")
            archive.writestr("b.html", "<title>NR</title><p>Handover setup</p>")
            archive.writestr("empty.html", "")
            archive.writestr("broken.html", "bad")
        source = server.get_or_create_source(root, "ericsson")
        with server.db_connect() as db:
            db.execute("""INSERT INTO packages(id, source_id, vendor_id, path, filename, title, product, updated_at)
                          SELECT 1, ?, id, ?, 'example.alx', 'Demo', 'NR 5G', 'today'
                          FROM vendors WHERE slug='ericsson'""", (source, str(path)))
        original = server.parse_page

        def parse(raw, name):
            if name == "broken.html":
                raise ValueError("test unreadable page")
            if name == "empty.html":
                return "", "", "", ""
            return original(raw, name)

        with patch.object(server, "parse_page", parse), patch.object(server.traceback, "print_exc"):
            server.IndexCoordinator.index_package(object(), 1)

    def test_counts_and_repair(self):
        with server.db_connect() as db:
            self.assertEqual(server.library_status(db)["indexed_pages"], 2)
            db.execute("UPDATE packages SET indexed_count=entry_count")
        server.initialize_database()
        with server.db_connect() as db:
            self.assertEqual(server.library_status(db)["indexed_pages"], 2)
            self.assertEqual(server.build_dashboard(db)["coverage"]["ericsson"]["pages"], 2)

    def test_modes(self):
        for mode in ["quick", "full"]:
            self.assertFalse(server.search_pages("handover missingword", mode=mode))
            self.assertFalse(server.search_pages("handover", mode=mode, vendor="zte"))
        self.assertEqual(len(server.search_pages("handover missingword", mode="any")), 2)
        self.assertEqual(len(server.search_pages("handover", mode="quick", vendor="ericsson")), 1)
        self.assertEqual(len(server.search_pages("handover", mode="full", package_id=1)), 2)

    def test_history_scope(self):
        server.record_ai_reads([1, 1, 2])
        server.record_ai_reads([1])
        with server.db_connect() as db:
            dashboard = server.build_dashboard(db)
        self.assertEqual(dashboard["coverage"]["ericsson"]["ai_read"], 2)
        for section in dashboard["catalog"][0]["sections"]:
            pages = server.recent_ai_pages("ericsson", "NR 5G", section["id"], 0)
            self.assertEqual(len(pages), section["ai_read"])
        self.assertEqual(len(server.recent_ai_pages("all", "", "", 1)), 1)
        self.assertFalse(server.recent_ai_pages("ericsson", "LTE 4G", "", 0))
        self.assertFalse(server.recent_ai_pages("zte", "", "", 0))

    def test_reader_reopens_modified_archive(self):
        path = server.DATA_DIR / "example.alx"
        reader = server.archive_reader(path)
        self.assertIn(b"Handover", reader.entry(path, "A.html")[1])
        path.unlink()
        with zipfile.ZipFile(path, "w") as archive:
            archive.writestr("new.html", "updated")
        self.assertEqual(reader.entry(path, "new.html")[1], b"updated")
        with self.assertRaises(KeyError):
            reader.entry(path, "a.html")

    def test_alex_contents(self):
        raw = (b'<!--@contents--><p class="HDR">Contents</p><div id="toc0" style="display:none">'
               b'<ul><li><a href="#overview">Overview</a></li></ul></div><!--@/contents-->')
        page = server.rewrite_document_html(raw, 1)
        self.assertIn(b'<details class="atlas-toc"', page)
        self.assertIn(b'href="#overview"', page)
