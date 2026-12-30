"""Tách câu hỏi tiếng Việt thành từ khóa tra được trong tài liệu kỹ thuật tiếng Anh."""
from __future__ import annotations

import re
import unicodedata

# Từ nối và từ hỏi: có mặt ở mọi văn bản tiếng Việt nên chỉ kéo kết quả lạc đề.
FILLERS = frozenset("""
a an and any are as at be by can do does explain for from give how i in is it list me of on or
please show tell that the their this to use used using was what when where which why will with you
ai anh ấy bạn bảng bằng bao bị biết bước cả các cách cái cần chi chỉ cho có của cùng cụ dùng đã đang
đâu đây để đến điều đó được em gặp gì giải giúp giữa hãy hay hiện hoạt hỏi hướng dẫn khác khi không
là làm lại lên liệu lưu mình mỗi một muốn nào nay này nên nếu ngắn nhau nhiều như những nhất nhé nó
nói ở phải qua ra rằng rồi sao sau so sánh sẽ sự tài tại tiết thế thể theo thì thích tiếp
tìm tôi tóm tắt trên trình bày trong trước từ tới và vẫn vào về vì việc viết với xin ý
""".split())

# Cụm dài đứng trước để không bị cụm ngắn ăn mất ("gộp sóng mang" trước "sóng mang").
GLOSSARY = tuple(sorted({
    "gộp sóng mang": "carrier aggregation",
    "kết hợp sóng mang": "carrier aggregation",
    "sóng mang": "carrier",
    "chuyển giao": "handover",
    "chọn lại cell": "cell reselection",
    "chọn cell": "cell selection",
    "tiết kiệm điện": "energy power saving",
    "tiết kiệm năng lượng": "energy power saving",
    "công suất": "power",
    "nguồn điện": "power supply",
    "điện áp": "voltage",
    "nhiệt độ": "temperature",
    "dữ liệu đầu vào": "input data",
    "dữ liệu": "data",
    "nhập dữ liệu": "import data",
    "các bước": "procedure",
    "quy trình": "procedure",
    "thiết kế": "design",
    "bản đồ số": "digital map",
    "mô phỏng": "simulation",
    "hiệu chỉnh": "calibration",
    "nghiệm thu": "acceptance",
    "trong nhà": "indoor",
    "cấu hình": "configuration",
    "khai báo": "configuration",
    "tham số": "parameter",
    "tính năng": "feature",
    "bộ đếm": "counter",
    "chỉ số": "KPI",
    "bản quyền": "license",
    "giấy phép": "license",
    "cảnh báo": "alarm",
    "sự cố": "fault troubleshooting",
    "xử lý lỗi": "troubleshooting",
    "lỗi": "fault",
    "nhiễu": "interference",
    "vùng phủ": "coverage",
    "phủ sóng": "coverage",
    "dung lượng": "capacity",
    "thông lượng": "throughput",
    "lưu lượng": "traffic",
    "tốc độ": "throughput",
    "độ trễ": "latency",
    "cân bằng tải": "load balancing",
    "chia tải": "load sharing",
    "dùng chung mạng": "RAN sharing",
    "chia sẻ mạng": "RAN sharing",
    "đồng bộ": "synchronization",
    "thay thế": "replace",
    "phần cứng": "hardware",
    "phần mềm": "software",
    "nâng cấp": "upgrade",
    "cài đặt": "install",
    "lắp đặt": "installation",
    "khởi động lại": "restart",
    "sao lưu": "backup",
    "khôi phục": "restore",
    "kiểm tra": "check",
    "giám sát": "monitoring",
    "trạng thái": "state status",
    "lệnh": "command",
    "truyền dẫn": "transport",
    "băng thông": "bandwidth",
    "băng tần": "band",
    "tần số": "frequency",
    "phổ": "spectrum",
    "ăng ten": "antenna",
    "anten": "antenna",
    "trạm": "node",
    "lân cận": "neighbor",
    "quan hệ lân cận": "neighbor relation",
    "gọi thoại": "voice",
    "rớt cuộc gọi": "call drop",
    "đường lên": "uplink",
    "đường xuống": "downlink",
    "truy cập ngẫu nhiên": "random access",
    "lập lịch": "scheduler",
    "bảo mật": "security",
    "bảo dưỡng": "maintenance",
}.items(), key=lambda pair: -len(pair[0])))

# Âm tiết tiếng Việt không mang dấu, dễ bị hiểu nhầm là thuật ngữ tiếng Anh.
PLAIN_VIETNAMESE = frozenset("""
ban bao binh bo cao chia chung chuyen con cong dan dang doi dong du dung ghi giao hai hang hay hoa khai khi
kho kinh lai lam loi mang may minh nam nay ngay nghe nguy nha nhanh nhau nhu ninh quan quang
quy sai sang sao sau sinh so tay thay tham thang thanh theo thi thong thu tin tra trung tuy vai
vi xa xem xoay xong xung xu yeu
""".split())

STRICT_LIMIT = 4

# "Muốn bật nó cần license gì?" có thuật ngữ nhưng vẫn đang nói về chủ đề câu trước.
BACK_REFERENCE = re.compile(
    r"(?<!\w)(?:nó|chúng|(?:tính năng|chức năng|tham số|lệnh|thiết bị|cái|loại|phần) (?:này|đó|ấy|trên))(?!\w)", re.I
)
# Hỏi đích danh tham số, bộ đếm, cảnh báo thì trang định nghĩa ngắn chính là câu trả lời.
DETAIL_WORDS = frozenset("parameter counter alarm command kpi class mo attribute".split())

VENDOR_NAMES = {
    "ericsson": "ericsson", "zte": "zte", "huawei": "huawei",
    "mentor": "mentor", "ranplan": "ranplan", "nokia": "nokia",
}


def has_vietnamese_mark(word: str) -> bool:
    return "đ" in word.lower() or any(
        unicodedata.combining(char) for char in unicodedata.normalize("NFD", word)
    )


def without_marks(value: str) -> str:
    plain = unicodedata.normalize("NFD", value.replace("đ", "d").replace("Đ", "D"))
    return "".join(char for char in plain if not unicodedata.combining(char))


PLAIN_FILLERS = frozenset(map(without_marks, FILLERS))


def analyze_question(question: str) -> dict[str, list[str]]:
    """Trả về thuật ngữ gốc, từ dịch, từ tiếng Việt còn nghĩa và hãng được nhắc tên."""
    text = unicodedata.normalize("NFC", question)
    # Gõ không dấu thì so bằng bản bỏ dấu, trừ cụm một âm tiết vì dễ trùng tiếng Anh.
    typed_plain = not has_vietnamese_mark(text)
    fillers = PLAIN_FILLERS if typed_plain else FILLERS
    remaining = text.lower()
    translated: list[str] = []
    for phrase, english in GLOSSARY:
        if typed_plain and " " in phrase:
            phrase = without_marks(phrase)
        pattern = rf"(?<!\w){re.escape(phrase)}(?!\w)"
        if re.search(pattern, remaining):
            remaining = re.sub(pattern, " ", remaining)
            translated.extend(english.split())
    left = set(re.findall(r"\w+", remaining))

    technical: list[str] = []
    vietnamese: list[str] = []
    vendors: list[str] = []
    seen: set[str] = set()
    for word in re.findall(r"\w+", text):
        key = word.lower()
        # Viết hoa toàn bộ là tên viết tắt: CA, MO, BAO không phải từ nối.
        acronym = len(word) > 1 and word.isupper() and not has_vietnamese_mark(word)
        if key in seen or key not in left or (key in fillers and not acronym):
            continue
        seen.add(key)
        if key in VENDOR_NAMES:
            vendors.append(VENDOR_NAMES[key])
        elif has_vietnamese_mark(word) or (key in PLAIN_VIETNAMESE and not acronym):
            vietnamese.append(word)
        elif len(word) > 1:
            technical.append(word)
    technical_keys = {word.lower() for word in technical}
    return {
        "technical": technical,
        "translated": [word for word in dict.fromkeys(translated) if word.lower() not in technical_keys],
        "vietnamese": vietnamese,
        "vendors": vendors,
    }


def search_plan(question: str) -> list[tuple[str, str]]:
    """Các lượt tìm từ chặt tới lỏng: (từ khóa, chế độ của search_pages)."""
    parts = analyze_question(question)
    technical, translated, vietnamese = parts["technical"], parts["translated"], parts["vietnamese"]
    plan: list[tuple[str, str]] = []
    if technical:
        # Đòi khớp đủ quá nhiều từ thì chỉ còn các cuốn hướng dẫn rất dài lọt qua.
        if len(technical) + len(translated) <= STRICT_LIMIT:
            plan.append((" ".join([*technical, *translated]), "full"))
            if len(technical) > 1:
                plan.append((" ".join(technical), "full"))
        plan.append((" ".join([*technical, *translated]), "any"))
    elif translated:
        if len(translated) <= STRICT_LIMIT:
            plan.append((" ".join(translated), "full"))
        plan.append((" ".join(translated), "any"))
    if not plan or len(vietnamese) > 1:
        plan.append((question, "any"))
    return list(dict.fromkeys(plan))


def asks_for_detail(question: str) -> bool:
    parts = analyze_question(question)
    words = [*parts["technical"], *parts["translated"]]
    return any(word.lower() in DETAIL_WORDS or re.search(r"[a-z][A-Z]|_", word) for word in words)
