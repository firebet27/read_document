"""Tệp đã xóa phải rời danh mục, nhưng ổ chưa sẵn sàng thì giữ nguyên chỉ mục."""
import tempfile
import threading
import unittest
from pathlib import Path
from unittest.mock import Mock, patch

import server


class MissingFilesTest(unittest.TestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        base = Path(temp.name).resolve()
        self.root = base / "Huawei"
        self.root.mkdir()
        self.indexer = Mock(lock=threading.Lock(), pending=set())
        state = patch.multiple(server, DATA_DIR=base, DB_PATH=base / "test.db", INDEXER=self.indexer)
        state.start()
        self.addCleanup(state.stop)
        server.initialize_database()
        self.source = server.get_or_create_source(self.root, "huawei")
        for name in ("one.pdf", "two.pdf"):
            (self.root / name).write_bytes(b"test")
        server.scan_source(self.source)
        with server.db_connect() as db:
            db.execute("UPDATE packages SET status='ready'")
            for row in db.execute("SELECT id, filename FROM packages").fetchall():
                page = db.execute("INSERT INTO pages(package_id, entry_name, title, body) VALUES (?, 'page-1.html', ?, 'antenna')",
                                  (row["id"], row["filename"])).lastrowid
                db.execute("INSERT INTO pages_fts(rowid, title, docno, body) VALUES (?, ?, '', 'antenna')", (page, row["filename"]))

    def names(self):
        with server.db_connect() as db:
            return [row["filename"] for row in db.execute("SELECT filename FROM packages ORDER BY filename")]

    def test_deleted_file_leaves_library_and_search(self):
        (self.root / "one.pdf").unlink()
        self.assertEqual(server.scan_source(self.source)["removed"], 1)
        self.assertEqual(self.names(), ["two.pdf"])
        self.assertEqual([hit["title"] for hit in server.search_pages("antenna", mode="full")], ["two.pdf"])

    def test_empty_folder_or_busy_disk_keeps_index(self):
        with patch.object(server, "file_is_gone", return_value=False):
            (self.root / "one.pdf").unlink()
            self.assertEqual(server.scan_source(self.source)["removed"], 0)
        (self.root / "two.pdf").unlink()
        self.assertEqual(server.scan_source(self.source)["removed"], 0)
        self.assertEqual(self.names(), ["one.pdf", "two.pdf"])

    def test_package_being_indexed_is_kept(self):
        (self.root / "one.pdf").unlink()
        with server.db_connect() as db:
            self.indexer.pending = {row["id"] for row in db.execute("SELECT id FROM packages")}
        self.assertEqual(server.scan_source(self.source)["removed"], 0)

    def test_watcher_waits_one_more_pass(self):
        observed, handled = {}, {}
        server.scan_source(self.source, observed=observed, handled=handled)
        (self.root / "one.pdf").unlink()
        first = server.scan_source(self.source, observed=observed, handled=handled)
        second = server.scan_source(self.source, observed=observed, handled=handled)
        self.assertEqual((first["removed"], second["removed"]), (0, 1))


class RetryContextTest(unittest.TestCase):
    def test_retry_uses_the_sources_it_cites(self):
        prompts = []

        def routes(system, message, *args, **kwargs):
            prompts.append(system)
            return ("[THIẾU NGUỒN]" if len(prompts) < 3 else "xong [Nguồn 1]"), "9router", False

        found = {"saved": [{"name": "x"}], "reused": 0}
        with patch.object(server, "retrieve_context", side_effect=[("cũ", [{"page_id": 1, "vendor": "zte", "excerpt": "x"}]),
                                                                   ("mới", [{"page_id": 2}])]), \
                patch.object(server, "run_ai_routes", side_effect=routes), \
                patch.object(server.web_library, "covers", return_value=True), \
                patch.object(server, "research_web", return_value=found), \
                patch.object(server, "record_ai_reads"):
            result = server.call_ai("ZTE carrier aggregation", None, None, [], True, True)
        self.assertTrue(prompts[2].endswith("mới"))
        self.assertEqual(result["citations"], [{"page_id": 2}])


if __name__ == "__main__":
    unittest.main()
