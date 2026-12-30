"""On-demand search and ingestion of technical documents from public manufacturer sites."""
from __future__ import annotations

import hashlib
import io
import ipaddress
import json
import logging
import re
import socket
import tempfile
import threading
import time
import urllib.parse as url
import urllib.request as http
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

from lxml import html, etree

import onedrive_sync as library
import radio_lookup as radio
from question_search import analyze_question

# Only sites controlled by the manufacturer. Neither question text nor AI output
# can set a destination host, a local filename or a download directory.
SITES = {
    "zte": ("www.zte.com.cn", "support.zte.com.cn"),
    "huawei": ("www.huawei.com", "carrier.huawei.com", "support.huawei.com", "e.huawei.com", "www-file.huawei.com"),
    "ericsson": ("www.ericsson.com",),
    "ranplan": ("www.ranplanwireless.com",),
    "mentor": ("www.teoco.com",),
}
CATALOGS = {
    "zte": "https://www.zte.com.cn/sitemap.xml",
    "huawei": "https://www.huawei.com/en/href-sitemap-x-default.xml",
    "ericsson": "https://www.ericsson.com/en",
    "ranplan": "https://www.ranplanwireless.com/sitemap.xml",
    "mentor": "https://www.teoco.com/",
}
LIMIT = 16 * 1024**2
POOL = ThreadPoolExecutor(8, thread_name_prefix="vendor-web")
LOCK = threading.Lock()
CACHE = {}
TECH = re.compile(r"\b(?:lte|nr|5g|4g|ran|rru|aau|bbu|tdd|fdd|mimo|wireless|antenna[s]?|radio|"
                  r"beamforming|microwave|backhaul|ranplan|network planning|baseband|enodeb|gnodeb|"
                  r"handover|carrier aggregation|cellular|spectrum|network slicing|qcell|fronthaul)\b", re.I)
MODEL = re.compile(r"(?:aau|rru|air|zxran|zxsdr|bbu|radio|a96|r89|r92|r88|b|n)\d{1,6}[a-z0-9]{0,5}$",re.I)
BAD = re.compile(r"/(?:login|logout|register|account|subscribe|careers?|investors?|photos|videos|shop|"
                 r"privacy|search|auth|payment|cart|sustainability|events?|consumer)(?:[/.?_-]|$)",re.I)


def valid(link, hosts):
    try:
        p = url.urlsplit(link)
        return (p.scheme == "https" and p.netloc.lower() in hosts and not p.fragment
                and not re.search(r"[\s\\\x00-\x1f]",link) and len(link) <= 1500
                and (p.hostname == "www.bing.com" or not BAD.search(p.path))
                and not re.search(r"\.(?:zip|rar|exe|js|css|jpg|png|gif|svg|mp4|msi)$",p.path,re.I))
    except ValueError:
        return False


class NoRedirect(http.HTTPRedirectHandler):
    def redirect_request(self, *args):
        return None


def fetch(link, hosts, limit=LIMIT):
    opener = http.build_opener(NoRedirect)
    deadline = time.monotonic() + 9
    for _ in range(4):
        if not valid(link,hosts):
            raise ValueError("Ngoài danh sách nguồn")
        host = url.urlsplit(link).hostname
        if any(not ipaddress.ip_address(a[4][0]).is_global for a in socket.getaddrinfo(host,443)):
            raise ValueError("Địa chỉ mạng riêng")
        req = http.Request(link,headers={"User-Agent":"DocAtlas/1.0 (technical library)",
                                         "Accept":"text/html,application/pdf,application/xml,*/*;q=0.8"})
        try:
            resp = opener.open(req,timeout=4)
        except http.HTTPError as e:
            with e:
                if e.code not in (301,302,303,307,308) or not e.headers.get('Location'):
                    raise
                link = url.urldefrag(url.urljoin(link,e.headers["Location"]))[0]
            continue
        with resp:
            if resp.status != 200 or int(resp.headers.get("Content-Length",0)) > limit:
                raise ValueError("Tệp quá lớn hoặc không khả dụng")
            buf = bytearray()
            while chunk := resp.read(65536):
                buf.extend(chunk)
                if len(buf) > limit or time.monotonic() > deadline:
                    raise ValueError("Vượt giới hạn tải")
            return link, resp.headers.get_content_type(), bytes(buf)
    raise ValueError("Quá nhiều chuyển hướng")


def terms(question):
    parts = analyze_question(question)
    words = [*parts["technical"], *parts["translated"]]
    return list(dict.fromkeys(w.lower() for w in words if re.fullmatch(r"[A-Za-z0-9]{2,30}",w)
                 and w.lower() not in ("ko","ok","gi","nao","com","the","co","hay","web","internet","pdf","docx","help","link")))[:12]


def topic_words(words):
    return set(words) - {"white","paper","whitepaper","manual","series","specifications","specification",
                         "technical","guide","description","document","datasheet","product","support","solution"}


def covers(words, text):
    tokens = set(re.findall("[a-z0-9]+",text.lower()))
    topics = topic_words(words)
    return (len(text) >= 160 and all(w in tokens for w in topics if MODEL.fullmatch(w))
            and len(tokens.intersection(topics)) >= min(3,len(topics)))


def search_words(words, spec):
    # Never send user-supplied sentences, local text, file names or site identifiers to search engines.
    if spec:
        return ["AAU","RRU", *("n"+b for b in spec["bands"]), *spec["configs"]]
    return [w for w in words if TECH.fullmatch(w) or MODEL.fullmatch(w)
            or w in {"aggregation","carrier","frequency","power","capacity","slicing","mobility",
                     "synchronization","sharing","optimization","indoor","massive","network","configuration","alarm"}][:7]


def catalog(vendor):
    entry = CACHE.get(vendor)
    if entry and time.monotonic()-entry[0] < 21600:
        return entry[1]
    link,_,raw = fetch(CATALOGS[vendor], SITES[vendor], 6*1024**2)
    links = [x.decode("utf-8","ignore") for x in re.findall(rb"<loc>\s*([^<\s]+)\s*</loc>",raw)]
    if not links:
        links = [url.urljoin(link,a) for a in html.fromstring(raw).xpath("//a/@href")]
    links = list(dict.fromkeys(a for a in links if valid(a,SITES[vendor])
                               and (vendor != "zte" or "/global/" in a)))
    CACHE[vendor] = (time.monotonic(),links)
    return links


def search(vendor, words):
    if not words:
        return []
    q = "site:" + SITES[vendor][0].removeprefix("www.") + " " + " ".join(words)
    link = "https://www.bing.com/search?format=rss&setlang=en-US&q="+url.quote(q)
    _,_,data = fetch(link,("www.bing.com",),512000)
    xml = etree.fromstring(data,parser=etree.XMLParser(resolve_entities=False,no_network=True))
    return [x for x in xml.xpath("//item/link/text()") if valid(x,SITES[vendor])]


def discover(vendors, words, spec):
    keys = search_words(words,spec)
    jobs = {v:(POOL.submit(catalog,v),POOL.submit(search,v,keys)) for v in vendors}
    seeds = json.loads(radio.REFERENCES.read_text(encoding="utf-8")) if spec and radio.REFERENCES.is_file() else []
    deadline = time.monotonic()+7
    result = {}
    for v, tasks in jobs.items():
        links = {}
        for task in tasks:
            try:
                for link in task.result(timeout=max(0,deadline-time.monotonic())):
                    path = url.urlsplit(link).path.lower()
                    tokens = set(re.findall("[a-z0-9]+",path))
                    score = sum(5 if MODEL.fullmatch(w) else 2 for w in topic_words(words) & tokens)
                    if spec:
                        score += 5*len(tokens & {"aau","rru","8t8r","32t32r","antenna","tdd","mimo"})
                    if score and not any(t in tokens for t in ("recruitment","award","financial","annual","sponsor")):
                        links[link] = score + 3*int("product" in path) + 3*int(path.endswith(".pdf"))
            except Exception as e:
                logging.info("Catalog %s: %s",v,type(e).__name__)
        # A saved URL is only a discovery hint. Fetch and check the actual document again.
        for seed in seeds:
            if (seed["vendor"] == v and valid(seed["url"],SITES[v]) and
                    any(radio.matches(b,seed["excerpt"]) for b in spec["bands"])):
                links[seed["url"]] = 100
        result[v] = sorted(links,key=lambda x:(-links[x],len(x)))[:5]
    return result


def clean(text):
    return " ".join(re.sub(r"[\x00-\x08\x0b\x0c\x0e-\x1f]", "",text).split())


def article(data):
    tree = html.fromstring(data.decode("utf-8",errors="replace"))
    for n in tree.xpath("//script|//style|//nav|//footer|//form|//noscript|//iframe|//aside|//header|//*[@hidden]"):
        n.drop_tree()
    title = clean(tree.xpath("string(//title)") or tree.xpath("string(//h1)"))[:175]
    if not title or re.search(r"sign in|log in|captcha|access denied|404|not found|verify you",title,re.I):
        raise ValueError("Trang không có nội dung")
    areas = tree.xpath("//div[normalize-space(@class)='richtext' or normalize-space(@class)='news-detail-content']")
    if not areas:
        areas = tree.xpath("//article") or tree.xpath("//main") or [tree]
    lines = []
    for area in areas:
        for n in area.xpath(".//h2|.//h3|.//p|.//li[not(.//p or .//li)]|.//tr"):
            s = clean(" ".join(n.itertext()))
            if len(s)>14 or n.tag in ("h2","h3"):
                lines.append((n.tag,s))
    if not lines or len(lines)>1800:
        raise ValueError("Trang không phải tài liệu")
    return title, lines


def pdf(data, link):
    from pypdf import PdfReader
    if not data.startswith(b"%PDF-") or b"%%EOF" not in data[-4096:]:
        raise ValueError("PDF không đầy đủ")
    reader = PdfReader(io.BytesIO(data))
    if reader.is_encrypted or len(reader.pages)>450:
        raise ValueError("PDF khóa hoặc quá lớn")
    if re.search(rb"/(?:JavaScript|JS|Launch|OpenAction|EmbeddedFiles?|RichMedia|XFA|AA)\b",data):
        raise ValueError("PDF chứa nội dung chủ động")
    title = (reader.metadata.title if reader.metadata else None) or Path(url.urlsplit(link).path).stem
    return clean(str(title))[:175], [("p", clean(page.extract_text() or "")) for page in reader.pages[:40]]


def relevance(body, words, spec):
    if not TECH.search(body) or len(body)<250:
        return 0
    if spec:
        norm = body
        if not re.search(r"\b(?:AAU|RRU|antenna|radio|MIMO|TDD)\w*",norm,re.I):
            return 0
        bands = sum(radio.matches(b,norm) for b in spec["bands"])
        tr = any(radio.has_config(c,norm) for c in spec["configs"])
        dual = bool(radio.DUAL.search(norm) or re.search(r"dual[- ]\d+T\d+R",norm,re.I))
        if bands != len(spec["bands"]) or not (tr or dual):
            return 0
        return bands*4+tr+dual
    tokens = set(re.findall("[a-z0-9]+",body.lower()))
    if any((MODEL.fullmatch(w) or w.isdigit() and len(w)>=3) and w not in tokens for w in words):
        return 0
    topics = topic_words(words)
    hits = topics & tokens
    if not hits - {"5g","4g","network","technical","guide","radio","configuration","feature","lte","nr"}:
        return 0
    return len(hits) if len(hits)>=min(3,len(topics)) else 0


def download(link,vendor,words,spec,follow=True):
    final,mime,data = fetch(link,SITES[vendor])
    if mime == "application/pdf":
        title,blocks = pdf(data,final)
        binary = data
    elif mime in ("text/html","application/xhtml+xml") and len(data)<=3500000:
        title,blocks = article(data)
        binary = None
        # Some product pages are landing pages for an English datasheet.
        if follow and set(words).intersection(re.findall("[a-z0-9]+",title.lower())):
            for anchor in html.fromstring(data).xpath("//a[@href]"):
                pdf_link = url.urldefrag(url.urljoin(final,anchor.get("href")))[0]
                if (not valid(pdf_link,SITES[vendor]) or not url.urlsplit(pdf_link).path.lower().endswith(".pdf")
                    or re.search("privacy|cookie|legal|terms of use",anchor.text_content(),re.I)):
                    continue
                try:
                    if report := download(pdf_link,vendor,words,spec,False):
                        return report
                except Exception as e:
                    logging.info("Linked PDF %s: %s",vendor,type(e).__name__)
                break
    else:
        return None
    body = "\n".join(t for _,t in blocks)
    if not spec:
        headline = set(re.findall("[a-z0-9]+",(title+" "+url.urlsplit(final).path).lower()))
        if not (topic_words(words) & headline):
            return None
        if {"white","paper"}.issubset(words) and not topic_words(words).issubset(headline):
            return None
    if not follow and not binary:
        return None
    if vendor=="mentor" and not re.search(r"\bmentor\b",body,re.I):
        return None
    score = relevance(body,words,spec)
    if not score:
        return None
    key = hashlib.sha256(binary or clean(body).encode()).hexdigest()
    return dict(url=final,title=title,blocks=blocks,binary=binary,sha=key,score=score)


def save(db,root,vendor,doc,spec):
    root = root.resolve()
    if not root.is_dir():
        raise ValueError("Thiếu kho trên ổ F")
    previous = db.execute("SELECT path FROM web_imports WHERE sha=? AND vendor=?",(doc["sha"],vendor)).fetchone()
    if previous and Path(previous[0]).is_file() and Path(previous[0]).resolve().is_relative_to(root):
        return Path(previous[0]), False
    title = re.sub(r'[^\w .()+-]+', ' ', doc["title"])
    title = clean(title).strip(". ")[:94].strip() or "Technical document"
    category = library.subject(vendor,library.norm(title))
    if spec and vendor in ("zte","huawei","ericsson"):
        category = {"zte":"03 - Phần cứng","huawei":"04 - Giải pháp vô tuyến","ericsson":"04 - Vô tuyến và đồng bộ"}[vendor]
    folder = root / category / "Internet"
    if not folder.resolve().is_relative_to(root):
        raise ValueError("Sai thư mục")
    dest = folder / (radio.VENDORS[vendor]+" - "+title+(" - "+doc["sha"][:10])+(".pdf" if doc["binary"] else ".docx"))
    # Export readable article text only. Never persist active website markup, scripts or arbitrary attachments.
    with tempfile.TemporaryDirectory(dir=root) as temp:
        path = Path(temp) / "source.part"
        if doc["binary"]:
            path.write_bytes(doc["binary"])
        else:
            from docx import Document
            out = Document()
            out.add_heading(doc["title"],0)
            out.add_paragraph("Nguồn chính hãng · " + doc["url"])
            out.add_paragraph("Bản văn bản của trang web · " + library.now()[:10])
            for tag,line in doc["blocks"]:
                if tag in ("h2","h3"):
                    out.add_heading(line,1 if tag=="h2" else 2)
                else:
                    out.add_paragraph(line,style="List Bullet" if tag=="li" else None)
            out.save(path)
        checksum = library.digest(path)
        for row in db.execute("""SELECT path FROM packages JOIN vendors ON vendors.id=packages.vendor_id
                               WHERE size_bytes=? AND path LIKE ? AND slug=?""",
                              (path.stat().st_size, "%"+dest.suffix,vendor)):
            other = Path(row[0])
            if other.is_file() and library.digest(other) == checksum:
                return other,False
        if dest.exists():
            raise FileExistsError("Đã có tệp cùng tên")
        library.publish(path,dest,checksum,library.stamp(path))
    db.execute("""INSERT OR REPLACE INTO web_imports(sha,vendor,path,url,created) VALUES(?,?,?,?,?)""",
               (doc["sha"],vendor,str(dest),doc["url"],library.now()))
    return dest,True


def research(connect,roots,scan,question,vendors,spec=None):
    """No content from local documents is sent to public search services."""
    info = dict(checked=0, failed=0, saved=[], reused=0, pending=0, vendors=[])
    words = terms(question)
    if not spec and not words:
        return info
    targets = {}
    with connect() as db:
        for v in vendors:
            if v not in SITES or v not in roots or roots[v].drive.lower() != library.LIBRARY.drive.lower():
                continue
            row = db.execute("""SELECT s.id FROM sources s JOIN vendors v ON v.id=s.vendor_id
                              WHERE v.slug=? AND s.path=? AND s.enabled=1""",(v,str(roots[v].resolve()))).fetchone()
            if row:
                targets[v] = row[0]
    if not targets:
        return info
    info["vendors"] = [radio.VENDORS[v] for v in targets]
    found = discover(targets,words,spec)
    tasks = [(v,POOL.submit(download,link,v,words,spec)) for v,links in found.items() for link in links]
    deadline = time.monotonic()+10
    docs = {v:{} for v in targets}
    for vendor,job in tasks:
        try:
            doc = job.result(timeout=max(0,deadline-time.monotonic()))
            info["checked"]+=1
            if doc:
                docs[vendor].setdefault(doc["sha"],doc)
        except Exception as e:
            info["failed"]+=1
            logging.info("Download %s: %s",vendor,type(e).__name__)
    paths = []
    with LOCK:
        for v,items in docs.items():
            for doc in sorted(items.values(),key=lambda x:-x["score"])[:2]:
                try:
                    with connect() as db:
                        path,created = save(db,roots[v],v,doc,spec)
                    paths.append(str(path))
                    if created:
                        info["saved"].append(dict(vendor=radio.VENDORS[v],name=path.name,folder=path.parent.parent.name,url=doc["url"]))
                    else:
                        info["reused"]+=1
                except Exception:
                    info["failed"]+=1
                    logging.exception("Web import %s",v)
            if any(file["vendor"]==radio.VENDORS[v] for file in info["saved"]):
                scan(targets[v])
    end = time.monotonic()+7
    while paths:
        with connect() as db:
            paths = [path for path in paths if not db.execute("SELECT 1 FROM packages WHERE path=? AND status='ready'",(path,)).fetchone()]
        if not paths or time.monotonic()>end:
            break
        time.sleep(.15)
    info["pending"]=len(paths)
    return info
