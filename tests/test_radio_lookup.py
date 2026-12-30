import json
import unittest
from unittest.mock import patch

import radio_lookup as radio
import server


class RadioLookupTests(unittest.TestCase):
    question = "ZTE và Huawei có radio dual-band B40 và B78 cho 8T8R và 32T32R không?"

    def test_scope_and_normalization(self):
        spec = radio.profile(self.question)
        self.assertEqual(spec["bands"], ["40", "78"])
        self.assertEqual(spec["configs"], ["8T8R", "32T32R"])
        self.assertEqual(spec["vendors"], ["zte", "huawei"])
        self.assertIn("GHz", spec["note"])
        self.assertIsNone(radio.profile("ZTE hỗ trợ tính năng 5G nào?"))
        self.assertIsNone(radio.profile("ZTE đồng thời hỗ trợ B40 n78 trong CA?"))
        self.assertEqual(radio.profile("Ericsson RRUs 2,3 GHz + 3,5 GHz 8T 8R")["bands"], ["40","78"])
        with patch.object(server, "retrieve_context", return_value=("", [])) as retrieve:
            server.call_ai(self.question, 5, 12)
            retrieve.assert_called_once_with(self.question, 5, 12)

    def test_reject_cross_vendor_and_missing_citations(self):
        spec = radio.profile("ZTE B40 + n78 8T8R")
        sources = [{"vendor":"huawei","kind":"Kho F","title":"a","excerpt":"B40 + n78 dual-band 8T8R"}]
        for refs in ([1],[7],["1"]):
            payload = json.dumps({"rows":[dict(vendor="zte",config="8T8R",detail="abc",refs=refs,match=True)]})
            with self.assertRaises(ValueError):
                radio.render(spec, sources, payload)
        with patch.object(server, "search_pages", return_value=[]) as search:
            self.assertEqual(server.search_question("Huawei XR666", None), [])
            self.assertTrue(all(c.kwargs.get("vendor") == "huawei" for c in search.call_args_list))

    def test_two_skus_cannot_be_joined(self):
        spec = radio.profile("ZTE B40 n78 8T8R")
        sources = [dict(vendor="zte", kind="Kho F", title="Product Functions",excerpt=part)
                   for part in ("R1 B40 8T8R", "R2 n78 8T8R")]
        payload = json.dumps({"rows":[dict(vendor="zte",config="8T8R",detail="Có",refs=[1,2],match=True)]})
        row = radio.render(spec, sources, payload)[0]
        self.assertEqual(row["status"], "Chưa đủ căn cứ")
        self.assertNotEqual(row["detail"], "Có")
        sources[0]["excerpt"] = "AAU dual-band B40 n78 8T8R"
        self.assertEqual(radio.render(spec, sources, payload)[0]["status"], "Có căn cứ")
        sources[0]["kind"] = "Bản đăng lại"
        self.assertEqual(radio.render(spec, sources, payload)[0]["status"], "Cần xác minh")

    def test_empty_sources_still_cover_all_pairs(self):
        rows = radio.render(radio.profile(self.question), [])
        self.assertEqual(len(rows), 4)
        self.assertFalse(any(row["refs"] for row in rows))
