import sqlite3
from tempfile import TemporaryDirectory
from pathlib import Path
from unittest import TestCase
from unittest.mock import patch

from docx import Document

import web_library as web
import radio_lookup as radio
import server

Q = "ZTE Huawei radio dual-band B40 + n78 8T8R 32T32R"
SITE = "https://www.zte.com.cn/global/product_index/wireless_access/new-aau.html"
CONTENT = b"""<title>AAU Radio Series</title><main><script>bad()</script>
<p>Dual-band AAU supports 2.3 GHz+3.5 GHz, power 400W.</p><p>""" + b"Radio technical data. "*14+b"</p></main>"


class WebLibraryTests(TestCase):
    def test_only_approved_origins(self):
        hosts = web.SITES["zte"]
        self.assertTrue(web.valid(SITE,hosts))
        for url in ["http://www.zte.com.cn/demo", "https://127.0.0.1/", "https://www.zte.com.cn.attacker.test/p",
                    "https://www.zte.com.cn@localhost/a", "https://www.zte.com.cn/account/x",
                    "https://www.zte.com.cn/a.exe", "https://www.zte.com.cn:123/"]:
            self.assertFalse(web.valid(url,hosts))
        self.assertNotIn("internal",web.search_words(["internal","BBU","site002"],None))

    def test_html_filter_and_dedup(self):
        spec = radio.profile(Q)
        with patch.object(web,"fetch",return_value=(SITE,"text/html",CONTENT)):
            doc = web.download(SITE,"zte",[],spec)
            self.assertIsNone(web.download(SITE,"zte",[],radio.profile("ZTE B3 + B8 8T8R")))
        with TemporaryDirectory() as folder, sqlite3.connect(":memory:") as db:
            db.executescript("""CREATE TABLE web_imports(sha,vendor,path,url,created);
                CREATE TABLE packages(path,size_bytes,vendor_id); CREATE TABLE vendors(id,slug);""")
            dest,created = web.save(db,Path(folder),"zte",doc,spec)
            self.assertTrue(created)
            self.assertEqual(dest.parent.name,"Internet")
            text = "\n".join(p.text for p in Document(dest).paragraphs)
            self.assertIn(SITE,text)
            self.assertNotIn("bad()",text)
            doc["url"] += "?alias=1"
            self.assertEqual(web.save(db,Path(folder),"zte",doc,spec),(dest,False))
            self.assertEqual(len(list(Path(folder).rglob("*.docx"))),1)

    def test_no_external_call_when_scoped_or_off(self):
        with patch.object(server,"research_web") as online, patch.object(server,"retrieve_context",return_value=("",[])):
            server.call_ai(Q,3)
            server.call_ai("Huawei AAU5368md",None,internet=False)
            server.call_ai("ZTE RRU",None,page_id=42)
            online.assert_not_called()

    def test_real_radio_needed_and_missing_vendor_only(self):
        spec = radio.profile("ZTE Huawei B40 n78 8T8R")
        evidence = [dict(vendor="zte",page_id=8,excerpt="AAU dual-band B40 n78 8T8R"),
                    dict(vendor="huawei",page_id=9,excerpt="dual-band B40 n78 8T8R antenna platform")]
        self.assertEqual(radio.missing(spec,evidence),["huawei"])
        self.assertFalse(radio.satisfies(spec,"8T8R","Dual-band B40 n78 antenna 8T8R"))
        self.assertEqual(web.relevance("5G " * 100,["5g"],None),0)
        words = web.terms("Huawei Antenna Digitalization White Paper")
        self.assertFalse(web.covers(words,"5G antenna white paper "*15))
        self.assertFalse(web.relevance("5G antenna white paper "*15,words,None))
        self.assertTrue(web.relevance("Antenna Digitalization white paper "*15,words,None))
        self.assertFalse(web.topic_words(words) & {"white","paper"})
        with self.assertRaises(ValueError):
            web.pdf(b"<html>Login</html>",SITE)

    def test_generic_question_retrieved_again_after_import(self):
        webinfo = {"saved":[{"name":"manual.pdf"}],"reused":0}
        with patch.object(server,"research_web",return_value=webinfo) as online, \
             patch.object(server,"retrieve_context",side_effect=[("",[]),("manual",[])]) as retrieve, \
             patch.object(server,"run_ai_routes",return_value=("done","9router",False)):
            self.assertEqual(server.call_ai("ZTE QCell", None)["answer"],"done")
            self.assertEqual(retrieve.call_count,2)
            online.assert_called_once_with("ZTE QCell",["zte"])
