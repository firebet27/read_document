import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch
from reportlab.pdfgen.canvas import Canvas
from pptx import Presentation

import onedrive_sync as sync
from office_documents import slide_sections


class SyncTests(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        root = Path(tmp.name)
        self.source = root / "source"
        self.target = root / "dest"
        self.data = root / "state"
        self.folder = self.source / "Project_Mentor"
        self.folder.mkdir(parents=True)
        self.target.mkdir()

    def pdf(self, name="Mentor 5G User Guide.pdf", body="Mentor 5G PCI Optimization User Guide"):
        path = self.folder / name
        doc = Canvas(str(path))
        doc.drawString(35, 700, body)
        doc.save()
        return path

    def run_sync(self, **opts):
        return sync.sync(self.source, self.target, self.data, min_age=0, **opts)

    def test_preview_duplicate_revision_and_retention(self):
        file = self.pdf()
        self.assertEqual(self.run_sync(dry=True)["added"], 1)
        self.assertFalse(list(self.target.rglob("*.pdf")))
        self.assertEqual(self.run_sync()["added"], 1)
        copy = self.folder / "Renamed Mentor Manual.pdf"
        copy.write_bytes(file.read_bytes())
        self.assertEqual(self.run_sync()["existing"], 2)
        self.pdf(body="Mentor 5G User Guide second edition")
        self.assertEqual(self.run_sync()["added"], 1)
        file.unlink()
        copy.unlink()
        self.assertEqual(self.run_sync()["added"], 0)
        self.assertEqual(len(list(self.target.rglob("*.pdf"))), 2)

    def test_only_technical_content(self):
        self.pdf("Hop dong Mentor 5G User Guide.pdf")
        self.pdf("Mentor Training.pdf", "Invoice No 25 Mentor training 5G")
        self.pdf("Mentor Manual.pdf", "Lunch and staff planning")
        self.pdf("~$Mentor User Guide.pdf")
        self.pdf("Mentor 5G.pdf", "Appointment schedule")
        (self.folder / "Setup.exe").touch()
        self.assertEqual(self.run_sync()["added"], 0)
        self.assertFalse(list(self.target.rglob("*")))

    def test_incomplete_file_and_retry(self):
        file = self.pdf()
        self.assertEqual(sync.sync(self.source, self.target, self.data)["waiting"], 1)
        with patch.object(sync.shutil, "copyfile", side_effect=OSError("busy")):
            self.assertEqual(self.run_sync()["errors"], 1)
        self.assertFalse(list(self.target.rglob("*.part")))
        self.assertEqual(self.run_sync()["added"], 1)
        self.assertEqual(file.read_bytes(), next(self.target.rglob("*.pdf")).read_bytes())

    def test_training_slides(self):
        deck = Presentation()
        slide = deck.slides.add_slide(deck.slide_layouts[0])
        slide.shapes.title.text = "Ultima Mentor network optimization"
        file = self.folder / "Mentor PCI Optimization.pptx"
        deck.save(str(file))
        self.assertEqual(self.run_sync()["added"], 1)
        target = next(self.target.rglob("*.pptx"))
        self.assertEqual(target.parent.name, "03 - Đào tạo và tối ưu")
        self.assertIn("Ultima Mentor", next(slide_sections(target))[1])
