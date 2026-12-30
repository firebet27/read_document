import tempfile
import unittest
from pathlib import Path
from unittest.mock import Mock, patch

import server


class MentorLibraryTest(unittest.TestCase):
    def test_scan_mentor_and_rescan_without_duplicates(self):
        with tempfile.TemporaryDirectory() as folder:
            root = Path(folder).resolve()
            indexer = Mock()
            indexer.lock = server.threading.Lock()
            indexer.pending = set()
            with patch.multiple(server, DATA_DIR=root, DB_PATH=root / "test.db", INDEXER=indexer):
                server.initialize_database()
                source = server.get_or_create_source(root, "mentor")
                training = root / "02 - Đào tạo NSA-NR"
                training.mkdir()
                f = training / "Mentor_Training_demo_V2.pdf"
                f.write_bytes(b"test")
                (training / "~$draft.pdf").touch()
                (training / "installer.exe").touch()
                (root / "Mentor_Server_Admin_Help.chm").touch()
                self.assertEqual(server.scan_source(source)["found"], 2)
                with server.db_connect() as db:
                    rows = db.execute("SELECT id, product, version FROM packages ORDER BY id").fetchall()
                    self.assertEqual({row["product"] for row in rows}, {"Server Admin", "Đào tạo NSA-NR"})
                    doc = next(row for row in rows if row["product"] == "Đào tạo NSA-NR")
                    self.assertEqual(doc["version"], "V2")
                    db.execute("UPDATE packages SET status='ready'")
                with patch.object(server, "pdf_pages", return_value=[("Trang 1", "PCI Optimization")]):
                    server.IndexCoordinator.index_standalone(indexer, doc["id"], f, server.package_title(f, "mentor"), "mentor")
                self.assertEqual(server.scan_source(source)["queued"], 0)
                self.assertEqual(len(server.search_pages("PCI Optimization", vendor="mentor", mode="full")), 1)
                with server.db_connect() as db:
                    self.assertEqual(db.execute("SELECT section FROM page_catalog").fetchone()[0], "training")
                    self.assertEqual(server.library_status(db)["packages"], 2)
