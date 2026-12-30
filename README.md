# DocAtlas

DocAtlas là app local để đọc, tìm kiếm toàn văn, quản lý và hỏi AI trên thư viện tài liệu viễn thông.

- Ericsson Alex (`.alx`)
- ZTE eReader (`.zed` / `.ZED`)
- Mentor Server Admin Help (`.chm`, qua Windows HTML Help) và tài liệu đào tạo Ultima Mentor (`.pdf`)
- Huawei Carrier Support (`.pdf`)
- RanPlan và Cell Planning (`.pdf`, `.docx`, `.xlsx`, `.xls`)

App đọc trực tiếp nội dung HTML, bảng, ảnh và file đính kèm trong gói; không giải nén hoặc thay đổi tài liệu gốc.

## Chạy trên Windows

1. Cài Python 3.11+ và Node.js 22+.
2. Đặt gói Ericsson trong `F:\Alex`, gói ZTE trong `F:\Library\ZTE_Alex` và tài liệu Mentor trong `F:\Library\Mentor`, hoặc thêm thư mục khác từ giao diện. Nếu chưa có `F:\Alex`, app dùng `F:\Library\Ericsson_Alex` mặc định cho Ericsson.
3. Nhấp đúp `Start DocAtlas.cmd`.
4. Mở `http://127.0.0.1:8765` nếu trình duyệt chưa tự mở.

Lần đầu chạy, DocAtlas tự cài phần giao diện, quét các thư mục nguồn và lập chỉ mục nền. Gói nhỏ được đưa lên trước để có thể đọc và tìm sớm. Chạy `Stop DocAtlas.ps1` để dừng máy chủ local.

### Bố trí kho trên ổ F

Các thư mục bên dưới được quét cả thư mục con. App kiểm tra thay đổi mỗi 15 giây khi đang chạy và chờ tệp ổn định qua hai lần quan sát.

| Kho | Thư mục | Cách chia nhóm |
| --- | --- | --- |
| Ericsson | `F:\Alex` | ENIQ, ENM, OMBS, vô tuyến, Baseband, 3G, 4G, 5G và phát hành |
| ZTE | `F:\Library\ZTE_Alex` | LTE, tính năng, phần cứng, bảo trì và NB-IoT |
| Huawei | `F:\Library\Huawei` | Truyền dẫn viba |
| Mentor | `F:\Library\Mentor` | Server Admin và đào tạo NSA-NR |
| RanPlan | `F:\Library\RanPlan` | Hướng dẫn, thiết kế, phủ sóng Indoor và nghiệm thu ATP |
| Cell Planning | `F:\Library\CellPlanning` | Vận hành và quản trị |

Với Mentor, Huawei, RanPlan và Cell Planning, đặt tài liệu vào thư mục con dạng `01 - Tên chủ đề` để hiển thị nhóm trên dashboard. Trong Thư viện có thể gõ tên chủ đề không dấu, ví dụ `dao tao`. Dùng **Toàn văn** khi cần tìm một cụm nằm trong nội dung PDF.

Trên máy này, `F:\Library\Ericsson_Alex` là liên kết đến `F:\Alex`. Cả hai đường dẫn mở cùng tài liệu. Thả tệp `.elxl` vào thư mục gốc của kho Ericsson. Các bản nén và bản sao cũ trong `99 - Lưu trữ` nằm ngoài phạm vi quét.

App ưu tiên hai thư mục RanPlan và CellPlanning trên F. Bản sao trên F hoạt động độc lập với OneDrive. Nếu chưa tạo hai thư mục này, app có thể dùng lại các thư mục OneDrive `04 RanPlan` và `03 CellPlanning` với bộ lọc tài liệu kỹ thuật. Có thể thay đổi nguồn mặc định qua `DOCATLAS_RANPLAN_PATH` và `DOCATLAS_CELLPLANNING_PATH`.

Với bản PDF scan ở hai kho này, cài các thư viện Python và đặt `vie.traineddata` cùng `eng.traineddata` từ [Tesseract tessdata_fast](https://github.com/tesseract-ocr/tessdata_fast) trong `.docatlas/tessdata` để bật OCR cục bộ. Sau khi thêm dữ liệu OCR, chọn **Quét lại nguồn** để cập nhật tệp đã lập chỉ mục.

Để thử nhanh đúng một gói nhỏ nhất của mỗi vendor:

```powershell
.\Start DocAtlas.ps1 -SampleOne
```

## Chức năng

- Đọc ALX, ZED và các trang HTML từ CHM ngay trong app. Tệp CHM gốc có thể tải từ thư viện.
- Trong **Dashboard → Chỉ mục tài liệu**, chọn vendor, dòng sản phẩm, mục và gói để xem số trang, tra từ khóa và mở tài liệu.
- Search toàn văn bằng SQLite FTS5 trên tiêu đề, mã tài liệu và nội dung.
- Quản lý nhiều nguồn theo vendor; quét lại, theo dõi tiến độ và bỏ gói khỏi chỉ mục mà không xóa file gốc.
- Tải lại gói ALX/ZED gốc.
- Hỏi AI theo gói đang mở hoặc toàn thư viện, có trích dẫn quay lại đúng trang tài liệu.
- Khi máy chủ chạy, cứ 15 giây DocAtlas kiểm tra các nguồn và thư mục con. File mới hoặc thay đổi được đưa vào hàng đợi sau hai lần kiểm tra có cùng dung lượng và thời điểm sửa đổi. File đã xóa hoặc chuyển chỗ được bỏ khỏi danh mục, trừ khi cả thư mục nguồn trống hoặc ổ đĩa chưa sẵn sàng.

## Kết nối AI

Trong **Kết nối AI**, chọn một trong các nhà cung cấp:

- Ollama local
- OpenAI / GPT
- Google Gemini
- Anthropic Claude
- HH Tech (`https://hhtechapi.net/v1`, mặc định `gpt-5.6-sol`)
- 9Router local (`http://127.0.0.1:20128/v1`, mặc định `gemini/gemini-3.5-flash-lite`). Chọn model hoặc combo đã cấu hình trong 9Router và nhập API key từ dashboard nếu router yêu cầu xác thực.
- API tương thích OpenAI (LM Studio, vLLM, LiteLLM hoặc gateway nội bộ)

Với OpenAI, Gemini và Claude, dán API key của tài khoản developer. Khóa được mã hóa bằng Windows DPAPI và chỉ lưu trong `.docatlas/secrets.json` trên máy hiện tại; khóa không được trả về giao diện, log hoặc Git. Có thể dùng biến môi trường `OPENAI_API_KEY`, `GEMINI_API_KEY`, `GOOGLE_API_KEY`, `ANTHROPIC_API_KEY` hoặc `DOCATLAS_AI_KEY` thay cho việc lưu khóa.

HH Tech và 9Router cũng hỗ trợ khóa riêng qua `HHTECH_API_KEY` và `NINE_ROUTER_API_KEY`. Nút **Kiểm tra** thử cấu hình đang nhập bằng một câu hỏi mẫu. Khi dùng **Hỏi AI**, DocAtlas gửi các đoạn trích tìm được tới nhà cung cấp đang chọn.

Chế độ mặc định **Tự động · 9Router → HH Tech** thử 9Router trước và chuyển sang HH Tech nếu tuyến chính lỗi hoặc trả lời rỗng. Cấu hình và khóa của từng tuyến được lưu riêng. Phần trả lời hiển thị nhà cung cấp thực tế và đánh dấu nếu đã chuyển sang dự phòng.

Tài khoản ChatGPT/Claude web và gói thuê bao chat không tự động cấp quyền API cho ứng dụng bên thứ ba. Gemini hỗ trợ OAuth nếu tự cấu hình Google Cloud OAuth client, nhưng bản local mặc định dùng API key để việc cài đặt gọn và an toàn hơn.

Nếu chưa có mô hình, DocAtlas vẫn trả về các đoạn tài liệu gần nhất và trích dẫn để chức năng tra cứu không bị chặn.

## Hỏi AI và đối chiếu radio

Nhập câu hỏi vào ô tìm kiếm rồi bấm **Hỏi AI** cạnh câu vừa nhập, hoặc mở bảng **Hỏi AI → Toàn thư viện → So sánh radio ZTE và Huawei**. Các câu hỏi về radio có tên hãng, băng tần và cấu hình như 8T8R, 32T32R hoặc dual-band được đối chiếu theo từng hãng và cấu hình. Ở phạm vi trang hoặc gói, trợ lý chỉ dùng nội dung đã chọn.

Chọn số nguồn để mở tài liệu trong thư viện. **Xem đoạn trích** hiện văn bản đã đưa vào mô hình. Khi có bản tải từ Internet, **Mở trang chính hãng** dẫn đến địa chỉ gốc. Nhãn **Cần xác minh** nhắc kiểm tra bản phát hành chính thức. **Chưa đủ căn cứ** có nghĩa các nguồn tìm thấy chưa chứng minh đủ điều kiện.

Trong phạm vi **Toàn thư viện**, **Tìm và lưu tài liệu hãng khi kho F chưa đủ** được bật mặc định. Với radio, DocAtlas kiểm tra từng cấu hình theo từng hãng. Với câu hỏi khác, ứng dụng kiểm tra mức khớp của các đoạn văn và tín hiệu thiếu nguồn từ AI. Khi cần, DocAtlas tra danh mục công khai của hãng và Bing bằng từ khóa kỹ thuật đã lọc. Dịch vụ tìm kiếm không nhận toàn văn câu hỏi hay trích đoạn nội bộ. Mô hình AI vẫn nhận câu hỏi và các đoạn trích theo thiết lập kết nối AI.

Chỉ tải từ danh sách tên miền HTTPS của ZTE, Huawei, Ericsson, RanPlan và TEOCO cho Mentor. Tài liệu cần đăng nhập, trang bị chặn và nội dung không khớp có thể bị bỏ qua. Mỗi lượt kiểm tra tối đa 5 liên kết ứng viên mỗi hãng và lưu tối đa 2 tài liệu mỗi hãng. Tệp PDF giữ định dạng gốc, tối đa 16 MiB và 450 trang, dùng 40 trang đầu để lọc. Trang HTML được lưu dưới dạng văn bản Word có URL, không kèm hình và mã trang. Tệp được lưu ở thư mục **Internet** trong nhóm tài liệu của hãng. Nội dung trùng được bỏ qua khi tải lại. Mở dòng **Internet** phía trên câu trả lời để xem kết quả.

**Dùng thêm ghi chú radio đã lưu** cho phép dùng các ghi chú trong `radio_references.json`, kể cả bản đăng lại có nhãn riêng. Tắt cả hai tùy chọn để chỉ tra tài liệu đã lập chỉ mục. Các bản đã tải vẫn nằm trong kho. Ở phạm vi trang hoặc gói, app không tìm ngoài Internet.

## Tự nhập từ OneDrive

Trên Windows, **Install OneDrive Sync.ps1** đăng ký tác vụ **DocAtlas - OneDrive technical documents** cho người dùng hiện tại. Tác vụ chạy khi đăng nhập và mỗi 15 phút khi máy hoạt động. Có thể đóng DocAtlas khi sao chép. Khi mở lại, app lập chỉ mục tệp mới. Xem trạng thái ở **Dashboard → Tổng hợp**.

Chương trình đọc tệp ở gốc OneDrive doanh nghiệp và các thư mục đã chọn trong `SOURCES` của `onedrive_sync.py`, gồm Project_Ericsson, Project_ZTE, Project_Huawei, Project_Mentor, 03 CellPlanning và 04 RanPlan. Dùng thư mục OneDrive tương ứng với hãng hoặc mảng để tiện phân loại. Tệp phải ổn định ít nhất một phút. Phạm vi gồm PDF, DOCX, PPTX, ALX, ELXL, ZED và CHM. Bộ lọc dựa trên đường dẫn, tên và nội dung mẫu khi đọc được. Tệp chưa rõ loại, bảng tính, hồ sơ hành chính và PDF khóa có thể bị bỏ qua.

Bản sao được xếp vào `F:\Library` theo nhóm. Tệp trùng nội dung được bỏ qua, tệp trùng tên nhưng khác nội dung được giữ riêng. Xóa bản trên OneDrive không xóa bản trên F. Dùng `python onedrive_sync.py --dry-run` để kiểm tra trước. Kết quả lượt chạy gần nhất nằm ở `.docatlas/onedrive/status.json`.

## Báo cáo kỹ thuật

Mở một tài liệu đã lập chỉ mục và chọn **Tạo báo cáo**. Có thể nhập trọng tâm phân tích hoặc để trống để tạo báo cáo tổng quan. Trích dẫn mở tài liệu gốc tại mục tương ứng nếu tài liệu có điểm neo cho mục đó. Nút **Word** và **PDF** tải báo cáo đã tạo cùng các liên kết trích dẫn. Liên kết trong tệp tải về mở tài liệu qua DocAtlas đang chạy trên máy có thư viện.

Trong **Chỉ mục tài liệu**, chọn **Tạo báo cáo AI** để tổng hợp nhiều trang trong mục. Phạm vi theo vendor, dòng sản phẩm, gói và từ khóa đã lọc. Khi bấm tạo, DocAtlas gửi các đoạn trích được chọn tới nhà cung cấp trong **Kết nối AI** và gắn trích dẫn về các trang đã sử dụng.

Xuất tệp yêu cầu `python -m pip install -r requirements.txt`. PDF dùng font Arial trên Windows.

## Dữ liệu local

Chỉ mục, tiến độ và cấu hình nằm trong `.docatlas/` và đã được loại khỏi Git. Xóa thư mục này để tạo lại toàn bộ chỉ mục; tài liệu gốc không bị ảnh hưởng.
