# BÁO CÁO KIỂM ĐỊNH HỌC THUẬT VÀ ĐỐI CHIẾU MÃ NGUỒN TOÀN DIỆN

**Tài liệu được kiểm định:** [`docs/KTHDV.docx`](file:///Users/apple/QUOCDUY/PBL6/docs/KTHDV.docx)  
**Kho mã nguồn đối chiếu:** `/Users/apple/QUOCDUY/PBL6`  
**Ngày kiểm định:** 30/11/2026  
**Phạm vi:** Đọc toàn bộ XML/văn bản (562 khối trong `word/document.xml`, 23 hình ảnh nhúng, header/footer/styles/numbering) và đối chiếu trực tiếp với mã nguồn thực tế (`backend/`, `ai/`, `frontend/`, `mobile/`, `.github/workflows/`).

---

## 1. TÓM TẮT ĐIỀU HÀNH (EXECUTIVE SUMMARY)

### 1.1. Kết luận tổng quan về mức độ sẵn sàng nộp bài
**KHÔNG ĐẠT YÊU CẦU ĐỂ NỘP NGAY (NOT READY FOR SUBMISSION).**

Báo cáo [`docs/KTHDV.docx`](file:///Users/apple/QUOCDUY/PBL6/docs/KTHDV.docx) có nền tảng kỹ thuật thực chất rất mạnh ở các chương phân tích sâu (đặc biệt Chương 5.4, Chương 5.5, Chương 6.1, Chương 6.5, Chương 6.6, Chương 7, Chương 8 và Chương 10), với nhiều thông số kỹ thuật khớp chính xác tuyệt đối với mã nguồn (ví dụ: toàn bộ 11 PostgreSQL schema và 94 bảng nghiệp vụ ở §8.3; cấu hình Nginx, Docker Compose, RAM cap 704 MiB trên VPS1 và chu trình deploy `VPS4 → VPS3 → VPS2 → VPS1` ở Chương 7).

Tuy nhiên, tài liệu đang ở **trạng thái bản nháp ghép nối chưa hoàn thiện**, tồn tại các lỗi nghiêm trọng cản trở trực tiếp việc nghiệm thu học thuật:
1. **Thiếu hụt cấu trúc bắt buộc:** Chương 11 (*Rủi ro và hạn chế kỹ thuật*) rỗng hoàn toàn nội dung (chỉ còn 4 dòng hướng dẫn viết bài `Guide` và nhãn phân công `Phụ trách soạn: Đạt`); mục *Tài liệu tham khảo* rỗng 100%; *Bảng phân công nhiệm vụ* để trống cột nhiệm vụ.
2. **Sót văn bản hướng dẫn và ghi chú nội bộ:** Còn 8 đoạn style `Guide` (kèm lỗi gõ phím `c mnnnnnnnnhỉ`), 14 đoạn style `OwnerTag` (gắn nhầm vào caption hình/bảng hoặc ghi tên người soạn), và các ghi chú rà soát nội bộ (`Ghi chú cho người duyệt...`, `-> Tài liệu hiện có...`, `(Đối chiếu kiến trúc CPU...)`).
3. **Header sai học phần & mất đánh số trang hàng loạt:** `header1.xml` ghi **`PBL5: DỰ ÁN KỸ THUẬT MÁY TÍNH`**; từ Mục 5.2 đến hết Chương 12 (hơn 85 trang) mất hoàn toàn Header, Footer và số trang do cấu hình section break quanh trang ngang Hình 5.1.
4. **Mâu thuẫn kỹ thuật cốt lõi giữa các chương và với mã nguồn:**
   - Khẳng định tuyệt đối *không truy vấn SQL chéo schema* (§5.5.1, §5.5.2, §12.2, Hình 5-x), trong khi `order-service` thực tế chạy SQL raw trực tiếp tới `"catalog_service"."services"` (như chính §5.4 đã ghi nhận).
   - Hạ tầng Production khai báo VM **ARM64 (Ampere Altra)** trong khi CI/CD build ảnh **`linux/amd64`** và script triển khai `host.py` khóa cứng `uname -m == 'x86_64'`.
   - Mâu thuẫn giữa các chương về kiến trúc runtime của **AI Service** (HTTP phi trạng thái vs Redis + RabbitMQ), trạng thái sẵn sàng của 6 dịch vụ **`health-only`**, quyền sở hữu chức năng **Khiếu nại** (`user-trust-service` vs `order-service`), và vai trò cổng người dùng của **Web Frontend**.
5. **Lỗi hình ảnh, bảng biểu và đánh số:** Nhiều caption giữ placeholder `x` (`Hình 5-x`, `Hình 6.x`, `Hình 7x`, `Bảng 5.x`), Hình 6.x ở Mục 6.4 bị copy nhầm tiêu đề của Mục 6.3, 2 hình còn khung chọn draw.io (`x` xanh), nhiều hình và bảng tràn lề A4 dọc (`9.11 in` / `9819 dxa` trên vùng in `6.26 in` / `9009 dxa`).

### 1.2. Thống kê tổng hợp số lượng phát hiện theo mức độ nghiêm trọng

| Mức độ (Severity) | Số lượng | Tóm tắt trọng tâm |
| :--- | :---: | :--- |
| **CRITICAL** | **6** | Chương 11 & Tài liệu tham khảo & Bảng phân công bị rỗng; sót prompt `Guide`/`OwnerTag`; header sai `PBL5` và mất số trang từ §5.2–Ch.12; mâu thuẫn truy vấn chéo `catalog_service.services`; xung đột kiến trúc CPU `amd64` vs `ARM64`; mâu thuẫn AI Service (stateless HTTP vs Redis/RabbitMQ) & kết quả kiểm chứng không thể tái lập / nhầm ước tính thành đo đạc. |
| **MAJOR** | **12** | Sai lệch hợp đồng sự kiện (`booking_proposal.finalized`, `bidding_closed`, `service_request.published`, `notification-service` Outbox); nhầm sở hữu *Khiếu nại*; thổi phồng phạm vi Web End-user; mâu thuẫn `health-only` giữa §6.6/§7.4 và §8.3; sai sót trên nhiều sơ đồ C4/Deployment/Sequence (`image5..image9`, `image11..image22`); caption `x`/trùng lặp/lệch Danh mục hình-bảng; tràn lề bảng & ảnh khổ lớn; thiếu chiều sâu phân tích & lặp lại giữa các chương. |
| **MINOR** | **10** | Sai lệch SSE keepalive (15s vs 25s tại Tracking); schema `auth` vs `auth_service`; chi tiết `422` vs `429` ở lần đăng nhập sai thứ 5; cache detail `3600s` thiếu ở Catalog; thống nhất thuật ngữ (`HandyGo`/`HANDYGO`, `đăng ký`/`đăng kí`, `kỹ thuật`/`kĩ thuật`, `sỡ hữu`, `hông báo`, `RET Proxy`, `teho`); chữ hoa/thường Heading 1 không đồng đều; lẫn font (`Times New Roman`, `Calibri`, `majorBidi`, `Wingdings`); câu văn quá dài (>45–96 từ); lỗi chính tả & dấu câu (`,,`, thiếu dấu đóng ngoặc). |
| **OBSERVATION** | **5** | Bỏ sót CLI tool `tracking-replay` (`13` thư mục app vs `12` dịch vụ); cấu hình `services.json` giữ nhãn `health-only` lạc hậu so với code; fallback secret mặc định trong `PricingEstimatorService` & `ai/matching`; `docs/dbml` chưa đồng bộ hoàn toàn với Prisma (thiếu `message-service`); nên bổ sung số liệu nguồn gốc & commit hash cho mọi phép đo hiệu năng/test. |
| **Tổng cộng** | **33** | — |

### 1.3. Những vấn đề ưu tiên sửa trước nhất
1. **Hoàn thiện nội dung bị rỗng và dọn sạch bản nháp:** Viết đầy đủ Chương 11, Tài liệu tham khảo, Bảng phân công nhiệm vụ; xóa toàn bộ 8 đoạn `Guide`, 14 đoạn `OwnerTag` dư thừa và 3 ghi chú nội bộ cho người duyệt.
2. **Khôi phục cấu trúc đánh số, Header/Footer và trang in:** Sửa `PBL5` → `KIẾN TRÚC HƯỚNG DỊCH VỤ` (hoặc PBL6), bật lại Header/Footer/Page Number cho `Sect#2` và `Sect#3`, thay toàn bộ placeholder `5-x`/`6.x`/`7x` bằng số thứ tự chuẩn và cập nhật lại Mục lục, Danh mục hình, Danh mục bảng.
3. **Thống nhất các mâu thuẫn kỹ thuật cốt lõi:** Giải trình minh bạch ngoại lệ đọc `catalog_service.services` của `order-service`; làm rõ kiến trúc CPU thực tế (`amd64` vs `ARM64`); tách bạch di sản legacy Redis/RabbitMQ khỏi runtime HTTP hiện hành của AI Service; đồng bộ trạng thái `health-only` giữa §6.6, §7.4 và §8.3; đối soát lại tên sự kiện và số liệu đo trong Bảng 10.1.

### 1.4. Các tuyên bố kỹ thuật không thể kiểm chứng từ kho mã nguồn (Unverifiable)
- Số lượng bản ghi dữ liệu thực tế trên Supabase PostgreSQL (`5.153` dòng ước lượng theo `n_live_tup` trong Bảng ở §8.3) vì không có quyền truy cập live database Production.
- Kết quả test tổng hợp **`71/71` (QS-1)**, **`104/104` (QS-2)**, **`36 unit` (QS-3)**, **`50/50 bảo mật` (QS-5)** và chỉ số **`0% lỗi HTTP 500`** thực thi trên môi trường thực: không tìm thấy tệp log/báo cáo khớp nguyên vẹn các tổ hợp số này trong repo.
- Trạng thái vận hành thực tế trên Production (chứng chỉ TLS trên `handygo.duyaivy.id.vn`, Vercel Hobby, Azure Container Apps `handy-go-ai`, Upstash, CloudAMQP, Supabase) và việc đã từng chạy `public_smoke` hay chưa do thiếu quyền truy cập hạ tầng cloud/VPS.
- Chi phí/hạn mức tín dụng thực tế của gói **Azure for Students** và **thời điểm rollout quy tắc hoa hồng** trên Production.

---

## 2. ĐÁNH GIÁ CHẤT LƯỢNG HỌC THUẬT TỔNG THỂ (OVERALL ACADEMIC QUALITY ASSESSMENT)

| Tiêu chí đánh giá | Đánh giá | Nhận xét chi tiết |
| :--- | :---: | :--- |
| **Cấu trúc và mạch logic tổng thể** | **Trung bình – Khá** | Khung báo cáo bám sát chuẩn tài liệu kiến trúc phần mềm (tương đồng cấu trúc arc42 + C4 Model + ADR + Quality Tree/Scenarios). Tuy nhiên, tính hoàn chỉnh bị phá vỡ nặng do Chương 11 và Tài liệu tham khảo bị bỏ trống, Chương 6 có nhiều tiểu mục chỉ dán hình/bảng mà không có lời dẫn hoặc kết luận. |
| **Văn phong học thuật tiếng Việt** | **Trung bình** | Phần văn xuôi chính ở Chương 1, 4, 8.1, 8.3, 9, 10 mạch lạc, khách quan; nhưng xen lẫn nhiều câu quá dài (60–96 từ), lỗi chính tả, lỗi dấu câu, dấu vết ghi chú nhóm/review và sự chênh lệch rõ rệt về giọng văn giữa các tác giả từng chương. |
| **Độ sâu phân tích vs Liệt kê** | **Trung bình – Khá** | Chương 5.5, 6.6, 8.2, 9.2 và 10.2 có phân tích trade-off và cơ chế bảo vệ dữ liệu (Outbox, CAS, Idempotency, Ledger) rất thực chất. Ngược lại, Chương 1, 3, 4.1, 5.2, 6.2–6.5 và 7.1–7.2 thiên về liệt kê bảng biểu và mô tả luồng cơ học, thiếu lý giải *tại sao* chọn phương án đó so với các lựa chọn khác. |
| **Độ chính xác kỹ thuật so với mã nguồn** | **Khá (nhiều điểm rất sát, nhưng có mâu thuẫn lớn)** | Khoảng 75–80% chi tiết về service, schema, bảo mật, Nginx, Docker Compose, Outbox/Inbox và thanh toán khớp chặt chẽ với code. Tuy nhiên, có ~20% điểm bị mâu thuẫn nội bộ hoặc lệch chi tiết code/triển khai (cross-schema SQL, `amd64` vs `ARM64`, AI Redis/RabbitMQ, `booking_proposal.finalized`, `health-only` vs §8.3). |
| **Chất lượng sơ đồ, bảng biểu và trình bày** | **Yếu** | Sơ đồ nhiều và giàu thông tin nhưng không đồng bộ phong cách (draw.io, PlantUML/Mermaid lẫn lộn), sót khung chọn draw.io, nhiều nhãn `x`, lỗi tràn lề ngang, và lỗi kỹ thuật Word làm mất số trang từ nửa sau báo cáo. |

---

## 3. ĐÁNH GIÁ VĂN PHONG HỌC THUẬT (ACADEMIC WRITING REVIEW)

### 3.1. Dấu vết bản nháp, ghi chú nội bộ và ngôn ngữ phi học thuật
Báo cáo chưa được biên tập thành văn bản học thuật hoàn chỉnh trước khi xuất bản; còn tồn tại nguyên vẹn các khối văn bản hướng dẫn nội bộ:
- **8 đoạn hướng dẫn (`Guide`):**
  - `P#258–259` (§5.5): *"Cần có: DB riêng cho từng service..."*, *"Minh chứng / đầu ra: Bảng nguồn dữ liệu chuẩn..."*
  - `P#425–426` (§7.2): *"Cần có: GitHub Actions..."*, *"Minh chứng / đầu ra: Sơ đồ pipeline..."*
  - `P#544–545, P#548–549` (Ch.11): *"Cần có: Rủi ro của môi trường VPS...; **c mnnnnnnnnhỉ** gắn nhãn “đang tồn tại”..."*, *"Cần có: Liệt kê việc tạm chấp nhận... query N+1 của admin được PM chấp nhận..."* (Lưu ý: chính `DashboardService` trong mã nguồn thực tế không hề bị N+1 như ghi chú cũ này nhắc tới).
- **Nhãn phân công (`OwnerTag`):** `P#260`, `P#427`, `P#546`, `P#550` đều ghi `"Phụ trách soạn: Đạt"`.
- **Ghi chú đối thoại với người duyệt / ký hiệu nháp:**
  - `P#333` (§5.5.5): `"(Ghi chú cho người duyệt — Mục 9 trong tài liệu PO đề xuất bộ đối soát chạy mỗi 60 giây; cấu hình hiện tại của payment-service là 15 giây)"` — đây là lời nhắn cho reviewer, không phải văn phong báo cáo.
  - `P#392` (§6.6): `"...trách nhiệm bù thiếu hụt. -> Tài liệu hiện có không ghi nhận phê duyệt đó."` — dùng mũi tên ASCII `->` và văn phong ghi chú rà soát.
  - `P#416` (§7.1): `"(Đối chiếu kiến trúc CPU: thông tin hạ tầng do nhóm cung cấp ghi VM dùng ARM64 (Ampere Altra)...)"` — văn phong ghi chú đối chiếu nội bộ.
  - `P#335` (đầu Chương 6): *"Đặt UML Sequence Diagram cho luồng cần giải thích tương tác; không cần một hình cho mỗi màn hình CRUD. Với mỗi luồng: điều kiện đầu vào → các bước chính → ngoại lệ → kết quả."* — đây là câu hướng dẫn template viết Chương 6 bị để sót!
- **Tính ghép nối không đồng đều giữa các chương:** Chương 8.3 (`P#468`) thậm chí viết *"Báo cáo này mô tả cách HANDYGO tổ chức và quản lý dữ liệu ở lớp backend..."* như một báo cáo con độc lập được dán nguyên văn vào mục 8.3 của báo cáo lớn.

### 3.2. Độ dài câu, cấu trúc đoạn và tính liên kết (Transitions)
Kết quả phân tích thống kê trên **242 câu văn xuôi** trong các đoạn thân bài (`Param`, `param1line`, `listSub`, `ListParagraph`):
- **Độ dài trung bình:** **27,4 từ/câu**; có **25 câu ≥ 45 từ**, câu dài nhất lên tới **96 từ** (`P#458`).
- **Ví dụ câu quá dài, nhồi nhiều mệnh đề:**
  - `P#458` (§8.1, **96 từ**): *"Do tài khoản đăng ký mới mang đồng thời hai vai trò Khách hàng và Thợ, quyền truy cập được kiểm soát chặt chẽ thêm thông qua trạng thái xác minh KYC và quyền sở hữu tài nguyên: hồ sơ KYC chỉ cho phép chủ tài khoản nộp và Quản trị viên phê duyệt; đơn hàng phân tách thao tác theo đúng khách hàng, thợ được gán và ngăn Quản trị viên tự ý duyệt hoàn tiền; riêng hội thoại nhắn tin chỉ giới hạn cho hai bên tham gia nhằm đảm bảo quyền riêng tư."* → Nên tách thành 2–3 câu ngắn theo từng nhóm tài nguyên (KYC, Order/Refund, Chat).
  - `P#485` (§8.3, **80 từ**) và `P#450` (§7.4, **77 từ**) dùng dấu chấm phẩy liên tiếp thay cho tách câu hoặc danh sách có cấu trúc.
- **Thiếu đoạn dẫn và chuyển ý (Transitions):**
  - Chương 6 có các tiểu mục **6.2** (*Đăng kí thợ và xác minh KYC*), **6.4** (*Tạo yêu cầu dịch vụ và matching ứng viên*) và **6.5** (*Báo giá và chọn thợ*) không có bất kỳ câu mở đầu hay phân tích văn xuôi nào — chỉ đặt ảnh sơ đồ tuần tự và bảng trạng thái ngay dưới tiêu đề mục! Điều này vi phạm chuẩn trình bày học thuật (mọi hình và bảng cần được giới thiệu, diễn giải và rút ra nhận xét trong văn bản).
  - Tương tự, mục **1.3**, **1.4**, **7.2** mở đầu bằng bảng mà không có câu dẫn nhập ngữ cảnh.

### 3.3. Lỗi chính tả, ngữ pháp và dấu câu
Ghi nhận hàng loạt lỗi cơ học cần hiệu đính:
- **Lỗi đánh máy / mất chữ:**
  - `P#544`: `c mnnnnnnnnhỉ` (lỗi kẹt phím thay cho "chỉ").
  - `TBL#239` (Row 10): `hông báo gửi tới người dùng...` (thiếu chữ **T** ở `"Thông báo"`).
  - `TBL#255` (Row 6): `RET Proxy` (sai chữ `"REST Proxy"`).
  - `TBL#498` (Row 1): `teho nhu cầu` (sai chính tả `"theo nhu cầu"`).
  - `TBL#558` (Caption `P#557` & TOC): `Danh mục thuật ngữ kĩ thuật và kiến của HandyGo` (thiếu chữ `"trúc"` sau `"kiến"`).
  - `P#433–434`: Dấu ngoặc mở `(pids_limit` bị ngắt xuống đoạn mới thành `).` ở `P#434`.
  - `P#223`: `...API nội bộ, Việc tách AI service...` (viết hoa sau dấu phẩy, lặp từ `"và sử dụng và triển khai"`).
  - `P#166`: `Backend–Web–Mobile` dùng dấu nối, `P#257` viết sai dấu thanh **`sỡ hữu`** (lặp lại ở `TBL#239`: `"Dữ liệu sỡ hữu"` và `P#257`: `"Nguyên tắc sỡ hữu"`, tổng 3 lần sai so với 18 lần viết đúng `"sở hữu"`).
  - `TBL#189` (Bảng 3.1): Cột `STT` chỉ đánh số `1` ở dòng đầu rồi bỏ trống dòng 2–7.
- **Lỗi dấu câu:**
  - Hai dấu phẩy liên tiếp (`,,`): `P#148` (`...xác minh thợ, , duyệt...`) và `TBL#239` Row 2 (`...ngành nghề thợ, , quản lý...`).
  - Khoảng trắng trước dấu phẩy: `TBL#239` Row 2 (`tài khoản ngân hàng , đánh giá`), `P#326`.
  - Thiếu khoảng trắng sau dấu chấm/hai chấm: `Hình 1.1.Sơ đồ...`, `Luồng truy cập từ người dùng tới ứng dụng và backend.Quy trình CI/CD`.

### 3.4. Thuật ngữ không nhất quán
- **Tên hệ thống:** Viết lẫn lộn **`HandyGo`** (31 lần), **`HANDYGO`** (6 lần — Chương 7, §8.3), **`HANDY GO`** (trong Hình 1.1, Hình 3.1, Hình 5.1) và **`Handy Go`** (`Hình 5-x`).
- **Quy tắc chính tả `i` / `y`:** Viết lẫn `đăng ký` (21) và `đăng kí` (3); `kỹ thuật` (10) và `kĩ thuật` (5); `kỳ vọng` (7) và `kì vọng` (1).
- **Thuật ngữ tác nhân:** Khi thì gọi **"Thợ"**, khi gọi **"người làm"** (`TBL#239`, `TBL#255`), khi gọi **"worker"** (lẫn tiếng Anh không giải thích ở đầu chương).
- **Số lượng & tên gọi cơ chế:** Khi nói *"kiến trúc hướng dịch vụ (SOA/Microservices)"* (Chương 2, 4.1), khi lại gọi thuần *"Microservices"* (Chương 5.1, 9.1) mà không phân biệt rành mạch mối quan hệ SOA–Microservices trong ngữ cảnh đồ án.

### 3.5. Liệt kê công nghệ thay vì phân tích vấn đề
- **Chương 1 & Chương 3:** Chủ yếu liệt kê bảng tính năng (FR-01..FR-25) và vai trò tác nhân, chưa phân tích bài toán nghiệp vụ cốt lõi (ví dụ: rủi ro xung đột lịch/nhận quá tải của thợ, bất cân xứng thông tin giá sửa chữa, bài toán tin cậy giao dịch hai phía).
- **Chương 4 & Chương 5.2:** Liệt kê trách nhiệm 11–12 dịch vụ nhưng chưa giải thích **tiêu chí cắt ranh giới dịch vụ (Bounded Context)** — tại sao `Payment` và `Wallet` tách riêng, hoặc tại sao `Order` giữ cả `ServiceRequest` + `BookingProposal` + `Order` thay vì tách thành 2 dịch vụ.
- **Chương 7:** Mô tả khá đầy đủ cấu hình triển khai, nhưng chưa phân tích sâu **điểm nghẽn cổ chai (Single Point of Failure)** khi toàn bộ ingress (Nginx + Gateway + Auth + User-Trust + Notification) dồn vào VPS1 có 1 GiB RAM (704 MiB container cap + OS/WireGuard).

---

## 4. ĐÁNH GIÁ TÍNH LOGIC VÀ NHẤT QUÁN NỘI BỘ (LOGICAL CONSISTENCY REVIEW)

### 4.1. Mâu thuẫn giữa các chương trong chính báo cáo
1. **Nguyên tắc "Không truy vấn chéo DB" (§5.5.1, §5.5.2, §12.2) vs Bảng giao tiếp (§5.4):**
   - §5.5.1 (`P#262`) khẳng định: *"mỗi service nghiệp vụ sở hữu một cơ sở dữ liệu logic riêng và không truy vấn trực tiếp dữ liệu trong cơ sở dữ liệu của service khác."* §5.5.2 (`P#292`) khẳng định thêm: *"Mỗi thành phần kết nối cơ sở dữ liệu (Prisma client) chỉ kết nối và truy vấn đúng schema của service mình"*.
   - Thế nhưng §5.4 (`TBL#255` dòng 16) lại ghi chính xác: `Order Service -> Catalog Service: Truy vấn SQL schema-qualified catalog_service.services`. Hai khẳng định này phủ định lẫn nhau và cần được giải trình như một *ngoại lệ kỹ thuật có chủ đích (technical debt / deliberate exception)*.
2. **Kiến trúc thực thi của AI Service (§2.1, §4.3.2, §5.5.1 vs §5.5.4 & Hình 5-x):**
   - §2.1 (`TBL#168`) và §5.5.1 (`P#277–278`) nói AI Service là dịch vụ suy luận HTTP không trạng thái, *"độc lập hoàn toàn với CSDL/Broker của Backend"*, không sở hữu CSDL.
   - Ngược lại, §5.5.4 (`TBL#321` dòng 2) ghi AI Service có *"Môi trường thực thi: Redis (AI_REDIS_URL) + RabbitMQ"* và *"Kết quả xác minh danh tính được phát qua RabbitMQ về User & Trust Service"*; Hình 5-x (`image8.jpg`) cũng vẽ tương tự. Trong khi đó, Hình 6.x KYC (`image12.png`) lại vẽ AI Service trả kết quả đồng bộ qua HTTP `POST /internal/v1/identity/analyze` cho KYC Worker của `user-trust-service`.
3. **Trạng thái vận hành của 6 dịch vụ `health-only` (§6.6, §7.4 vs §8.3):**
   - §6.6 (`TBL#375`) và §7.4 (`P#450`) nhấn mạnh 6 service (`order`, `bidding`, `matching`, `tracking`, `payment`, `wallet`) vẫn đang khai báo `health-only` trong `services.json`, *"không xem đây là xác nhận nghiệp vụ đã được bật trên Production"*.
   - Nhưng §8.3 (`P#486`) lại kết luận chắc chắn: *"Sáu service Order, Bidding, Matching, Tracking, Payment và Wallet đã được triển khai, kiểm thử và hoạt động tốt trong môi trường triển khai."*
4. **Chu kỳ bộ đối soát Payment (§5.5.5 vs tài liệu PO):**
   - `P#333` ghi chú thẳng sự vênh nhau giữa PO (60s) và cấu hình thực tế của `payment-service` (15s) dưới dạng ghi chú cho người duyệt.
5. **Tách biệt mục tiêu với nội dung thực hiện:**
   - Mục 1.2 liệt kê `FR-09` (Khách hàng *"gửi khiếu nại"*) và `FR-24` (Quản trị viên *"xử lý khiếu nại"*); Chương 4 (`TBL#205`) và Chương 5.5.4 (`TBL#313`) gán *"khiếu nại"* cho `User & Trust Service`, nhưng toàn bộ Chương 6 (*Góc nhìn thực thi*) lại xử lý tranh chấp/khiếu nại đơn hàng ở `Order Service` (§6.5 `disputed`) và không có luồng thực thi `complaints` nào của `User & Trust Service`.

### 4.2. Lỗi đánh số và nội dung bị trùng lặp giữa các phần
- **Trùng lặp nội dung trong Bảng 1.1 (`TBL#154`):** **`FR-11` và `FR-12` có mô tả giống hệt nhau 100%** (*"Quản lý chuyên môn, dịch vụ và khu vực hoạt động"*), dẫn đến thiếu mất chức năng *"Tiếp nhận yêu cầu và gửi báo giá"* của Thợ trong Bảng 1.1 (dù đã nêu ở đoạn văn Mục 1.2.1 và Hình 1.1)!
- **Lặp nội dung nặng giữa các chương:**
  - *Database-per-Service, Outbox, Idempotency* được giải thích tới 5 lần ở §4.2, §5.5, §8.2, §8.3 và §9.2.
  - *Phân bổ 4 VPS, WireGuard, Nginx, Docker Compose* được lặp lại ở §2.2, §4.3.3, §7.1, §7.2, §7.4 và §9.2 (thậm chí ngay trong Chương 7, cấu hình phần cứng 4 VPS `Standard_B2pts_v2` / `8 vCPU` / `4 GiB RAM` được lặp nguyên văn ở §7.1 `P#414` và §7.4 `P#452`).
  - *VNPay Sandbox & tắt rút tiền* lặp lại ở §2.2, §2.3.2, §3.1, §6.6, §7.4, §8.3.
- **Số lượng dịch vụ không đồng nhất:** §2.2 (`TBL#172`) và Hình 10.1 (`image23.png`) ghi **"12 dịch vụ"**, nhưng Bảng 2.1, Bảng 4.1 (`TBL#205`) và Bảng Service Ownership (`TBL#239`) đều chỉ có **11 hàng** (bỏ sót `API Gateway` ra khỏi bảng liệt kê dịch vụ, dù `api-gateway` là 1 trong 12 ứng dụng deploy trong `services.json`).
- **Mâu thuẫn ngày tháng:** Bìa báo cáo ghi **`ĐÀ NẴNG, 12/2026`**, trong khi Mục 6.6 (`TBL#375`) ghi *"Theo quyết định ngày 08/11/2026"*, và thời điểm kiểm định hiện tại là 30/11/2026 (cần kiểm tra lại tháng bảo vệ/nộp chính thức 12/2026 hay 11/2026).

### 4.3. Các mục không hoàn thành đúng vai trò của mình
- **Bảng phân công nhiệm vụ (`TBL#19`):** Toàn bộ cột `Các nhiệm vụ` bị bỏ trống (`''`, riêng dòng 3 chỉ có dấu `'.'`), nhưng cột `Đánh giá` vẫn điền `"Đã hoàn thành"`.
- **Chương 11 (*Rủi ro và hạn chế kỹ thuật*):** Không có bất kỳ bảng Risk Register hay Technical Debt nào như yêu cầu, chỉ còn prompt hướng dẫn.
- **Tài liệu tham khảo:** Trống hoàn toàn, không có chuẩn trích dẫn IEEE/APA hay danh sách tài liệu kiến trúc/tài liệu API chính thức nào (C4 Model, NestJS, Prisma, RabbitMQ, VNPay Sandbox, v.v.).

---

## 5. KIỂM ĐỊNH KỸ THUẬT ĐỐI CHIẾU VỚI MÃ NGUỒN (TECHNICAL SOURCE CODE VALIDATION)

### 5.1. Kiến trúc tổng thể & Cấu trúc Monorepo

| Tuyên bố trong báo cáo | Vị trí | Trạng thái | Bằng chứng mã nguồn thực tế & Giải thích |
| :--- | :--- | :---: | :--- |
| Backend dùng NestJS (Node.js/TS) Monorepo gồm `apps` và `libs`; dùng 12 dịch vụ và 8 thư viện lõi | §2.1 `TBL#168`, §2.2 `TBL#172`, Hình 10.1 | **PARTIALLY VERIFIED** | `backend/package.json` xác nhận NestJS `^12.0.3`, Prisma `7.10.0`, Vitest `^4.1.2`. `backend/libs/` có đúng **8 thư viện** (`auth`, `cloudinary`, `common`, `config`, `database`, `logger`, `rabbitmq`, `redis`) khớp `backend/nest-cli.json:22-156`. Tuy nhiên, `backend/apps/` có **13 thư mục**: ngoài 12 service chạy thường trực trong `backend/deploy/production/services.json`, còn có CLI tool **`tracking-replay`** (`backend/apps/tracking-replay/src/main.ts:1-46`, được khai báo trong `nest-cli.json:166-174`). Riêng `message-service` nằm ở `backend/apps/message-service` nhưng không khai báo trong `nest-cli.json` vì build riêng bằng `tsc` (`backend/package.json:11-15`). |
| `api-gateway` proxy qua REST với tiền tố `/api/v1`, timeout mặc định 15s, SSE `timeoutMs: 0`, xóa header `x-user-*`, xác thực JWT RS256 và chèn `x-internal-secret` | §5.4 `TBL#255`, §6.1, §8.1, §10.2 | **VERIFIED** | `backend/libs/common/src/bootstrap.ts:96` đặt global prefix `api/v1`. `backend/apps/api-gateway/src/proxy/proxy.constants.ts:14-117` định nghĩa đủ 13 route proxy (`auth`, `user-trust`, `ai-service` `/api/v1/ocr`, `catalog`, `bidding-service-sse`, `bidding`, `order`, `matching`, `payment`, `notification`, `wallet`, `tracking-service-sse`, `tracking`). `proxy.middleware.ts:50-51` đặt `timeoutMs: 0` cho SSE; `config.module.ts:47` đặt `upstreamTimeoutMs` mặc định `15000` ms. `gateway-auth.middleware.ts:46-50, 89-159` xóa `x-user-*` và `x-internal-secret` giả mạo kể cả trên public routes, xác minh RS256 qua `TokenVerifierService` (`libs/auth/src/token-verifier.service.ts:35-66`), rồi gắn `x-user-id`, `x-user-account-id`, `x-user-roles`, `x-user-permissions` và `x-internal-secret`. |
| `Web & Web Admin` (Next.js) phục vụ đồng thời cổng người dùng và trang quản trị | §2.1 `TBL#168`, Hình 5.1 | **PARTIALLY VERIFIED** | `frontend/src/app/(end-users)/services/` và `services/[id]/` cho phép tra cứu dịch vụ; `frontend/src/app/manager/` có các trang quản trị (`dashboard`, `user`, `kyc-verification`, `worker-applications`, `service-catalogs`, `orders`, `payments`). Tuy nhiên, `(end-users)/page.tsx`, `workers/page.tsx`, `map/page.tsx`, `download-app/page.tsx` và `manager/complainits/page.tsx`, `manager/reviews/page.tsx` chỉ là stub `<h1>` một dòng; Web không có luồng đặt thợ, đấu giá, ví hay chat của người dùng cuối. |
| Mobile App (React Native / Expo) dùng Expo Development Build thay Expo Go vì tích hợp Mapbox, camera, thông báo đẩy, SecureStore | §2.1 `TBL#168`, §2.3.2 | **VERIFIED** | `mobile/package.json` dùng `expo ~54.0.32`, `expo-dev-client ~6.0.20`, `@rnmapbox/maps ^10.3.11`, `expo-camera`, `expo-notifications`, `expo-secure-store`, `socket.io-client ^4.8.4`. `mobile/eas.json:45-58` cấu hình `developmentClient: true`; `mobile/app.config.ts:125-130` cấu hình Mapbox token qua biến môi trường. |

### 5.2. Auth, User & Trust, Catalog và Notification Services

| Tuyên bố trong báo cáo | Vị trí | Trạng thái | Bằng chứng mã nguồn thực tế & Giải thích |
| :--- | :--- | :---: | :--- |
| Auth Service gồm các controller/service đúng như Bảng 5.x; ký JWT RS256, OTP HMAC-SHA256 (10 phút), bcrypt, RPC `user.auth-status` (fail-closed, timeout 10s), Outbox poll 3s phát `user.registered` | §5.3 `TBL#251`, §6.1 `P#340-343` | **PARTIALLY VERIFIED** | Khớp gần như toàn bộ tên class trong `backend/apps/auth-service/src/`: `RegisterController`, `OtpController`, `LoginController`, `RegisterFlowService`, `OtpFlowService`, `PasswordResetFlowService`, `LoginFlowService`, `ChatSessionController`, `DashboardCustomersController`, `UserContactController`, `OtpService` (HMAC-SHA256, 10 phút), `SessionService` (7 ngày tuyệt đối, CAS rotation), `LoginLockoutService`, `UserTrustClient` (`user.auth-status`, timeout 10s, trả `424`/`403`/`503`), `OutboxPublisherService` (`libs/common/src/outbox/outbox-publisher.service.ts:26-29,173` poll 3s, 5 lần retry, `handy-go.dlq`). **Điểm sai lệch:** (1) `TBL#251` ghi `(schema: auth)` trong khi schema thực tế là `auth_service`; (2) `login-flow.service.ts:98-103` ở lần sai mật khẩu thứ 5 vẫn trả **`422`** (sau khi ghi khóa), đến lần thứ **6** trở đi mới trả **`429`** (báo cáo §6.1 & §10.2 QS-5 viết dễ hiểu nhầm là lần 5 trả `429`). |
| KYC nộp qua API trả `202 Accepted`, worker `user-trust-kyc-worker` `prefetch=1`, gọi AI timeout 360s, threshold `0.70`, retry 3 lần + DLQ, admin duyệt dùng Optimistic Lock (`409`); duyệt đăng ký dịch vụ dùng `expectedVersion` | §6.2 `image12.png`, `image13.png` | **PARTIALLY VERIFIED** | `kyc.controller.ts:55-129` trả `202`, hỗ trợ `Idempotency-Key`. `kyc-worker.service.ts:20-53,133-272` gọi `POST /internal/v1/identity/analyze` với `AI_INFERENCE_TIMEOUT_MS = 360000`, `DEFAULT_MAX_RETRIES = 3`, DLQ `user-trust-kyc-worker.dlq.event`. `kyc.repository.ts:461-475` dùng optimistic lock `version` trả `409 Conflict`. `user-trust-service.service.ts:3362-3629` duyệt đăng ký ngành nghề bằng `expectedVersion` + `outbox_events`. **Điểm lệch:** (1) `user-trust-service/src/main.ts:15-20` kết nối queue **`user-trust-service`** (`prefetchCount = 1`), còn `'user-trust-kyc-worker'` chỉ là hằng số dùng cho tiền tố DLQ (`kyc.constants.ts:2-3`); (2) Ngưỡng **`0.70`** (`face_match_threshold = 0.70`) nằm ở Python AI (`ai/app/domains/identity/core/config.py:54`), không nằm ở `user-trust-service`. |
| User & Trust Service quản lý **khiếu nại** (`complaints`) | §4.1 `TBL#205`, §5.5.4 `TBL#313` | **NOT FOUND / PARTIALLY VERIFIED** | Bảng `complaints` và `complaint_evidence` **có tồn tại** trong `backend/apps/user-trust-service/prisma/schema.prisma:283-316`, nhưng **không có bất kỳ controller hay service xử lý khiếu nại nào** trong `user-trust-service/src`. Nghiệp vụ khiếu nại/tranh chấp đơn hàng (cửa sổ 7 ngày) thực tế được cài đặt trong `order-service` (`orders.service.ts:1163-1200`). |
| Catalog Service tìm kiếm tiếng Việt không dấu, phân trang và cache Redis có fail-open về DB | §6.3, §10.2 QS-1 | **VERIFIED** | `backend/apps/catalog-service/src/common/catalog-search.ts:30-76` dùng `catalog_service.unaccent` + `normalize(..., NFC)` + `ILIKE`. `categories.service.ts:108-231` và `services.service.ts:148-259` dùng Redis TTL **`300s`** cho danh sách và **`3600s`** cho chi tiết; `libs/redis/src/redis.service.ts:54-113` bắt lỗi và trả `null` để fallback sang PostgreSQL. |
| Notification Service phát triển qua Outbox (`P#300`), dùng FCM (`PUSH_ENABLED=false` mặc định), allowlist/policy `NOTIFICATION_EVENT_POLICIES`, khử trùng bằng `consumed_events` | §2.3.2, §5.2, §5.4, §5.5.3 | **PARTIALLY VERIFIED** | `firebase-push.provider.ts:47` kiểm tra `PUSH_ENABLED === 'true'` (`.env.example:191` mặc định `false`); `notification-policy.ts:27-172` & `event-contracts.ts` kiểm soát 23 event và `NOTIFICATION_EVENT_POLICIES`; `event-processor.service.ts:39-59` dùng `consumed_events`. **Điểm bị phản bác:** `OutboxEvent` chỉ tồn tại trong `notification-service/prisma/schema.prisma:154-165`, hoàn toàn **không có publisher hay code tham chiếu** trong `notification-service/src` (trái với §5.5.3 `P#300` khẳng định `outbox_events` triển khai tại 10 service phát sự kiện gồm `notification-service`). |

### 5.3. Order, Bidding, Matching, Tracking và AI Services

| Tuyên bố trong báo cáo | Vị trí | Trạng thái | Bằng chứng mã nguồn thực tế & Giải thích |
| :--- | :--- | :---: | :--- |
| Order Service **không** truy vấn chéo trực tiếp DB của service khác (§5.5.1, §5.5.2) vs **có** truy vấn SQL `catalog_service.services` (§5.4) | §5.4 `TBL#255`, §5.5.1 `P#262`, §5.5.2 `P#292` | **CONTRADICTED** (đối với §5.5) / **VERIFIED** (đối với §5.4) | `order-service/src/service-requests/service-requests.service.ts:94` và `pricing-estimator.service.ts:84` thực thi trực tiếp `SELECT ... FROM "catalog_service"."services"`. Tuyên bố "không truy vấn chéo" ở §5.5.1–5.5.2 bị mã nguồn bác bỏ trực tiếp. |
| `DashboardService` (Admin Dashboard) chỉ đọc `order_service.orders` và gọi 4 API HTTP nội bộ (`INTERNAL_SERVICE_SECRET`) tới Bidding, Auth, User-Trust, Catalog | §5.5.2 `P#293`, `image9.jpg` | **VERIFIED** | `backend/apps/order-service/src/dashboard/dashboard.service.ts:45-303` truy vấn `order_service.orders` và gọi song song `GET /api/v1/internal/admin/dashboard/workers-with-bids`, `GET /api/v1/internal/admin/dashboard/registered-customers`, `GET /api/v1/internal/services/dashboard-summaries`, `POST /api/v1/internal/workers/dashboard-ranking` với `x-internal-secret` (không có lỗi N+1 query trong `DashboardService`). |
| Vòng đời `ServiceRequest` (24h bidding, 48h selection, scheduler 60s), `BookingProposal`, `Order` (tối đa 3 đơn, cách lịch 60p, bắt đầu sớm 30p, ≥1 bằng chứng, khiếu nại 7 ngày, HG-82 dismiss/rework/refund) | §6.4, §6.5 `TBL#364`, `TBL#367` | **PARTIALLY VERIFIED** | Quy tắc số (24h/48h, 60s scheduler, max 3 đơn, 60p gap, 30p early, ≥1 evidence, 7 ngày, HG-82 `dismiss`/`rework`/`refund`) **đều VERIFIED** trong `order.constants.ts`, `orders.service.ts`, `order-deadline-scheduler.service.ts`. **Điểm sai lệch:** (1) `OrdersService.acceptProposal` (`orders.service.ts:346`) phát `order.created`, **không** phát `booking_proposal.finalized` hay `service_request.converted_to_order` như `TBL#364` dòng 3 và `image16.png` bước 19 nêu; (2) `BookingProposalsService.withdraw` không phát sự kiện; (3) `BookingProposal` không có cột `expiresAt` riêng được scheduler quét mà ăn theo `ServiceRequest.selectionExpiresAt`; (4) `TBL#255` dòng 26 ghi `service_request.created` kích hoạt consumer, trong khi thực tế `service_request.published` mới kích hoạt Matching/Bidding (`service-requests.service.ts:868`). |
| Bidding Service có anti-sniping 2p nếu nộp ở 30s cuối (vòng mở), quét hết hạn mỗi 15s, CAS theo `version`, `bid_revisions`, tombstone cho `order.created`/`service_request.cancelled` | §6.5 `TBL#358`, `TBL#361`, §8.2, §10.2 QS-2 | **VERIFIED** | `bids.service.ts:38-47, 289-341, 475-656, 751-795`: `ANTI_SNIPING_TRIGGER_WINDOW_MS = 30s`, `ANTI_SNIPING_EXTENSION_MS = 2 phút` (tối đa 3 lần), CAS `updateMany` kèm `version: { increment: 1 }`, bảng `bid_revisions`. `round-expiration.scheduler.ts:12-91` chạy `15000ms`. `rounds.service.ts:484-615` tạo tombstone `cancelled`/`finalized` khi sự kiện đến sớm. |
| Matching Service lọc 7 điều kiện cứng (Haversine), tối đa 100 ứng viên gửi AI xếp hạng (Top 20 lưu DB, hiển thị Top 5), fallback `RuleBasedFallbackRanker`, timeout User-Trust 5s | `image15.png` (§6.4) | **VERIFIED** | `eligibility.service.ts:20-112` cài đủ 7 điều kiện cứng. `user-trust-candidate.provider.ts:34-35` timeout `5000ms`. `matching-orchestrator.service.ts:76, 217, 238, 246-291` cắt tối đa 100 ứng viên, `topN: 20`, `displayLimit: 5`, fallback `RuleBasedFallbackRanker`. `match-run.repository.ts:157` lưu Top 20; `customer-matching.controller.ts:141-151` cắt Top 5. |
| Tracking Service lưu 5 bảng (`tracking_flows`, `tracking_events`, `consumed_events`, `pending_tracking_events`, `rejected_tracking_events`), `write_sequence` chỉ ghi nối tiếp, SSE `Last-Event-ID`, Redis Pub/Sub, keepalive **15s** | §5.5.1, §5.5.3, §5.5.4, §8.2 `TBL#464` | **PARTIALLY VERIFIED** | 5 bảng, cơ chế `writeSequence` + `pg_advisory_xact_lock`, `pending_tracking_events`, `rejected_tracking_events`, `Last-Event-ID` và Redis Pub/Sub đều **VERIFIED** (`tracking-events.service.ts`, `timeline-stream.service.ts`). **Sai lệch:** SSE của Tracking phát heartbeat mỗi **25 giây** (`interval(25000)` tại `timeline-stream.service.ts:459`) kèm đồng bộ DB mỗi **5 giây** (`L451`), **không phải keepalive 15s** như `TBL#464` dòng 3 viết gộp chung cho cả Bidding và Tracking. Ngoài ra báo cáo bỏ sót hoàn toàn ứng dụng CLI `tracking-replay` (`backend/apps/tracking-replay/src/main.ts`). |
| AI Service là dịch vụ Python FastAPI độc lập CSDL/Broker (§2.1, §4.3.2, §5.5.1) vs dùng Redis (`AI_REDIS_URL`) + RabbitMQ phát `kyc.reviewing`/`kyc.failed` (§5.5.4, Hình 5-x) | §2.1, §4.3.2, §5.5.1, §5.5.4, Hình 5-x | **CONTRADICTED** | `ai/app/main.py:103-121` và `ai/docker-compose.yml:5-6` chứng minh AI Service hiện hành chạy hoàn toàn **stateless HTTP** (`/internal/v1/identity/analyze`, `/api/v1/ocr/cccd`, `/internal/ai/matching/rank`, `/internal/ai/pricing/estimate`). Module `identity.router`, Celery/Redis (`identity_tasks.py`) và RabbitMQ (`rabbitmq_publisher.py`) không hề được mount trong `main.py`. |

### 5.4. Payment, Wallet và Message Services

| Tuyên bố trong báo cáo | Vị trí | Trạng thái | Bằng chứng mã nguồn thực tế & Giải thích |
| :--- | :--- | :---: | :--- |
| Payment mở sau `order.completed`, phương thức `cash`/`point`, hoa hồng mặc định 10% (0–30%, `HALF_UP`, snapshot), VNPay Sandbox (HMAC-SHA512), chặn nạp mô phỏng & hoàn Cash trên Production (`PLATFORM_FEES`), reconciler 15s | §6.6 `TBL#373`, `TBL#375`, `P#382–392`, §5.5.5 `P#333` | **VERIFIED** | `order-events.service.ts:68-103`, `payment-money.ts:22-53`, `vnpay-topup.provider.ts:9-156`, `mock-topup.provider.ts:12-17` (chặn khi `NODE_ENV === 'production'`), `payment-orders.service.ts:87-277`, `refunds.service.ts:245-309` (maker-checker chặn tự duyệt), `wallet-service/src/refund-adjustment/refund-adjustment.service.ts:249-285` (chặn hoàn Cash trong production; ngoài production lấy từ `systemKey: 'PLATFORM_FEES'`), `payment-reconciler.service.ts:20-25` (mặc định `15_000` ms). |
| Wallet Service quản lý sổ cái duy nhất (`BigInt`, 1 Point = 1 VND), `SELECT ... FOR UPDATE`, `operation_id` / `idempotency_key` UNIQUE, tắt rút tiền mặc định | §5.5.3, §5.5.4, §6.6, §8.1 | **VERIFIED** | `wallet-service/prisma/schema.prisma:39-163`, `wallet-ledger.service.ts:127-129,348-350` (`FOR UPDATE`), `wallet-provisioning.service.ts:18,38` (tự tạo `PLATFORM_FEES`), `withdrawal.controller.ts:23-28` (`WALLET_WITHDRAWALS_ENABLED !== 'true'` → `503`). |
| Message Service dùng schema `message` (6 bảng), Socket.IO `/api/v1/chat/socket.io/`, 10 kết nối/user, chống trùng 2 lớp (cache 60s + `UNIQUE(sender_id, client_message_id)`), DB trigger cấp `sequence`, HMAC cursor, Phase 2 RabbitMQ (`OPEN`/`READ_ONLY`, phát `message.created`) | §5.5.1, §5.5.3, §6.7, §8.2, §10.2 QS-3 | **VERIFIED** | `message-service/prisma/schema.prisma:36-138` (`@@schema("message")`), `20261106000000_initial_message/migration.sql:180-192` (trigger `allocate_message_sequence`), `realtime.ts:47,60-61,127-163` (path, max 10 sockets/user, rate limits), `identity.ts:12-33` (JWT + `POST /internal/auth/chat-session`), `message.service.ts:60-63,391-408,767-780`, `security.ts:80-129` (`CursorCodec` HMAC-SHA256), `broker.ts:9-158` (queue `handygo.message.events.v1` + outbox `message.created`). |

### 5.5. Hạ tầng dữ liệu, Triển khai & Kiểm thử

| Tuyên bố trong báo cáo | Vị trí | Trạng thái | Bằng chứng mã nguồn thực tế & Giải thích |
| :--- | :--- | :---: | :--- |
| 11 PostgreSQL schema trên Supabase và tổng **94 bảng nghiệp vụ** (Auth 11, User&Trust 17, Notif 6, Order 10, Bidding 5, Matching 6, Tracking 5, Catalog 3, Payment 16, Wallet 9, Message 6) | §8.3 `TBL#473` | **VERIFIED** (cho cấu trúc schema/bảng) / **UNVERIFIABLE** (cho `5.153` dòng live) | Đếm trực tiếp toàn bộ `model` trong 11 tệp `backend/apps/*/prisma/schema.prisma` khớp **100%** (11+17+6+10+5+6+5+3+16+9+6 = **94 bảng**) và tên 11 schema trùng khớp hoàn toàn. |
| 4 VPS Azure (`10.77.0.1`–`10.77.0.4`), phân bổ container & RAM (VPS1 704 MiB), Nginx TLS 1.2/1.3, header bảo mật, SSE proxy, route thẳng Message tới VPS4, container hardening (`1000:1000`/`101:101`, `read_only`, `cap_drop: [ALL]`, `pids_limit`) | §7.1 `TBL#415`, §7.2, §7.4 | **VERIFIED** | `backend/deploy/production/compose.production.yml:11-180`, `services.json:5-204`, `nginx/handygo.conf:14-170`, `scripts/check-production-config.py:20-61` xác nhận từng con số chính xác (VPS1: 32+160+208+176+128 = 704 MiB; VPS2: 528 MiB; VPS3: 608 MiB; VPS4: 256 MiB). |
| 4 VPS dùng `Standard_B2pts_v2` (**ARM64 Ampere Altra**) trong khi workflow build `linux/amd64` | §7.1 `P#414, P#416`, §7.4 `P#452` | **CONTRADICTED** | `.github/workflows/backend-production.yml:117,128` build `platforms: linux/amd64`; `orchestrate.py:278` đặt `'platform': 'linux/amd64'`; **`host.py:796-797` kiểm tra và yêu cầu bắt buộc `uname -m == 'x86_64'`**! Nếu VM thực tế là `ARM64` như báo cáo ghi thì deploy script sẽ chặn ngay ở preflight/host verification (hoặc VM thực tế đang dùng dòng x86_64 như `B2s_v2`/`B2ats_v2`). |
| Pipeline CI/CD: PR vào `main`, `release` deploy Production qua GHCR `@sha256`, thứ tự `VPS4 → VPS3 → VPS2 → VPS1`, soak 20s, migration chỉ chạy khi phê duyệt, AI dùng Azure Container Apps `min-replicas: 0` | §7.3, §7.4 | **VERIFIED** | `.github/workflows/pr-ci.yml`, `backend-production.yml:12-145,204-217`, `orchestrate.py:24,278,360-372` (`ROLES = ('vps4', 'vps3', 'vps2', 'vps1')`, `time.sleep(20)`), `ai-azure-container-apps.yml:204-212` (`--min-replicas 0 --max-replicas 2`). |
| Kết quả kiểm thử ở Bảng 10.1 & Hình 10.1 (`273+` file test, `22/22` preflight, `266/268` Python, `85,7 / 91,6 / 190,4 ms`, `p50 = 85–180 ms`, `71/71`, `104/104`, `50/50`) | §10.1 `image23.png`, §10.2 `TBL#540` | **PARTIALLY VERIFIED** / **CONTRADICTED** / **UNVERIFIABLE** | • `273+` file test: **VERIFIED** (`279` file `.spec.ts` riêng ở backend, `483+` toàn repo).<br>• `22/22 preflight`: **VERIFIED** (`env-preflight.test.mjs` có 22 test case; `docs/payment-service/evidence/payment-recovery-2026-11-13.md:30`).<br>• `266/268 test Python`: **PARTIALLY VERIFIED (cũ)** — số liệu lịch sử ở `payment-recovery-2026-11-13.md:31`, hiện tại repo có `270` test Python (`268` chạy + `2` skip).<br>• `85,7 / 91,6 / 190,4 ms` & `47 / 27 / 7`: **VERIFIED** (`MESSAGE-PERFORMANCE-OPTIMIZATION.md:243-264`, `docs/message-service/PHASE-3-FINAL-HANDOFF.md:15`).<br>• `SSE cục bộ: p50 = 85–180 ms` (QS-2): **CONTRADICTED** — `bidding-sse-phase3-remediation.md:279-287` nêu đây là **ước tính cộng dồn** (16–34ms server + 50–120ms giả định mạng di động), không phải phép đo cục bộ thuần túy.<br>• `71/71` (QS-1), `104/104` (QS-2), `36 unit` (QS-3), `50/50 bảo mật` (QS-5), `0%` / `100%` runtime: **UNVERIFIABLE**. |

---

## 6. KIỂM ĐỊNH SƠ ĐỒ, BIỂU ĐỒ VÀ BẢNG SỐ LIỆU (DIAGRAM & CHART VALIDATION)

Báo cáo có **21 sơ đồ nghiệp vụ/kiến trúc** (`image3.png`–`image23.png`, ngoài 2 logo trường `image1.png`, `image2.png`). Dưới đây là kiểm định chi tiết từng hình:

### 6.1. Hình 1.1 (`image3.png`) — *Sơ đồ Use Case tổng quan của hệ thống*
1. **Số hình & caption:** `Hình 1.1.Sơ đồ Use Case tổng quan của hệ thống` (`P#151`)
2. **Vị trí:** Chương 1, Mục 1.2.1 (Mục lục hình ghi trang 8)
3. **Mục đích:** Thể hiện toàn bộ tác nhân và ca sử dụng chính của HandyGo.
4. **Điểm đúng:** Đủ 4 nhóm tác nhân (`End-users`, `Khách hàng`, `Thợ`, `Quản trị viên`); bao phủ đủ nhóm nghiệp vụ lớn từ đăng ký, tìm kiếm, đặt thợ, báo giá, thực thi, ví, chat, thông báo, KYC, quản trị.
5. **Điểm sai / thiếu:**
   - Tiêu đề hệ thống ghi `HANDY GO` (không khớp `HandyGo` trong văn bản).
   - `End-users` là tác nhân tiếng Anh tách rời, nhưng trong mô tả §1.1.2 chỉ nói *"ba nhóm người dùng chính"*; nếu `End-users` là khách chưa đăng nhập thì nên dùng quan hệ tổng quát hóa (generalization) hoặc Việt hóa thống nhất (`Khách vãng lai`).
   - Quan hệ `Quản trị viên` nối thẳng vào `Đăng nhập` nhưng lại không phân biệt `Quản trị viên` sử dụng Web Admin hay dùng chung ca sử dụng với `Khách hàng`/`Thợ` (dùng chung `auth/login`).
   - Một số đường nối cắt chữ trong hình bầu dục (ví dụ đường từ `Thợ` chạm cạnh trên chữ `Quản lý công việc...`, `Đăng ký hồ sơ...`).
   - Caption thiếu dấu cách sau dấu chấm (`Hình 1.1.Sơ đồ`).
6. **Bằng chứng:** `frontend/src/app/(end-users)/services/page.tsx`, `frontend/src/app/(auth)/login/page.tsx`, `document_dump.txt` `P#142, P#146–151`.
7. **Đề xuất sửa:** Việt hóa `End-users`, chuẩn hóa tên `HandyGo`, chỉnh kích thước oval để tránh đường nối đè chữ, sửa caption `Hình 1.1. Sơ đồ...`.

### 6.2. Hình 3.1 (`image4.png`) — *Sơ đồ ngữ cảnh hệ thống*
1. **Số hình & caption:** `Hình 3.1 Sơ đồ ngữ cảnh hệ thống` (`P#196`)
2. **Vị trí:** Chương 3, Mục 3.2 (Mục lục hình ghi trang 19)
3. **Mục đích:** C4 Level 1 (System Context) biểu diễn hệ thống HandyGo và các tác nhân/hệ thống ngoài.
4. **Điểm đúng:** Khớp bảng 3.3 (`Khách hàng`, `Thợ`, `Quản trị viên` và 4 hệ thống ngoài `FCM`, `Cloudinary`, `Email Service (SMTP)`, `Mapbox`).
5. **Điểm sai / thiếu:**
   - **Thiếu VNPay (Sandbox)** và **Azure Container Apps / Google/External AI** (hoặc nếu AI thuộc bên trong `[Software System]` thì lại thiếu **VNPay** — dù Bảng 2.3 đã liệt kê VNPay Sandbox là giao diện tích hợp ngoài cốt lõi!).
   - Mũi tên giữa 3 tác nhân và `HANDY GO` là **một chiều đi vào**, bỏ sót luồng phản hồi/thông báo đẩy/trạng thái gửi ngược ra người dùng.
   - Không ghi chú rõ `Chú giải (Legend)` theo chuẩn C4 Model.
6. **Bằng chứng:** `backend/apps/payment-service/src/topups/providers/vnpay-topup.provider.ts`, `document_dump.txt` `TBL#183` (Bảng 2.3), `TBL#198` (Bảng 3.3).
7. **Đề xuất sửa:** Bổ sung hộp `VNPay (Sandbox)` vào nhóm External Systems và cập nhật Bảng 3.3 tương ứng; sửa mũi tên 2 chiều hoặc tách luồng phản hồi cho tác nhân; thêm khung chú giải C4.

### 6.3. Hình 4.1 (`image5.png`) — *Sơ đồ chiến lược triển khai hệ thống*
1. **Số hình & caption:** `Hình 4.1. Sơ đồ chiến lược triển khai hệ thống` (`P#229`)
2. **Vị trí:** Chương 4, Mục 4.3.3 (Mục lục hình ghi trang 24)
3. **Mục đích:** Minh họa mô hình triển khai tổng quát ở mức chiến lược.
4. **Điểm đúng:** Thể hiện đúng Nginx làm reverse proxy, chia nhánh API Gateway → Business Services và nhánh Nginx → Message Service (REST · Socket.IO), tách `AI Service (Python · FastAPI · Azure Container Apps)`, và khối `PostgreSQL · RabbitMQ · Redis`.
5. **Điểm sai / thiếu:**
   - **Lỗi xuất ảnh nghiêm trọng:** Khối `Message Service` còn dính nguyên **khung chọn và các dấu `x` màu xanh của trình vẽ draw.io**!
   - Nhánh `Nginx -> API Gateway` ghi nhãn `REST`, bỏ sót **SSE** (Server-Sent Events cho Bidding & Tracking).
   - `Mobile / Web Client` không phân tách `Web` chạy trên `Vercel` và gọi thẳng `Cloudinary` (video) hay `Mapbox`.
   - Khối `Backend — Docker Compose` vẽ như 1 cụm chung, chưa thể hiện tính đa nút (`4 VPS + WireGuard`) dù đoạn văn `P#227` ngay phía trên nói về phân bổ nhiều VPS và WireGuard.
6. **Bằng chứng:** `backend/deploy/production/compose.production.yml`, `nginx/handygo.conf:71-143`, `document_dump.txt` `P#227–229`.
7. **Đề xuất sửa:** Xuất lại ảnh sạch (bỏ selection handles trên `Message Service`), thêm nhãn `REST / SSE`, làm rõ `4 VPS + WireGuard` hoặc ghi chú đây là mô hình logic trước khi tách 4 nút ở Chương 7.

### 6.4. Hình 5.1 (`image6.jpg`) — *Kiến trúc tổng quan của hệ thống*
1. **Số hình & caption:** `Hình 5.1 Kiến trúc tổng quan của hệ thống` (`P#236`, trang ngang)
2. **Vị trí:** Chương 5, Mục 5.1 (Mục lục hình ghi trang 25)
3. **Mục đích:** C4 Level 2 (Container Diagram) của toàn bộ hệ thống HandyGo.
4. **Điểm đúng:** Liệt kê đủ 11 service nghiệp vụ + API Gateway + Nginx + AI Service + RabbitMQ + Redis + Mobile App + Web App + 4 hệ thống ngoài (Mapbox, Email Service, FCM, Cloudinary); thể hiện đúng Auth gửi SMTP, Notification gửi FCM, Mobile dùng Mapbox.
5. **Điểm sai / thiếu:**
   - **Rối và thiếu đường kết nối cốt lõi:**
     - `API Gateway` có mũi tên đi sang `Tracking`, `Payment`, `Wallet`, `Notification` bị đứt/thiếu rõ ràng (chỉ thấy một đường đi xuống nhánh `Notification` rồi rẽ xuống đáy mà không vào từng box `Tracking`/`Payment`/`Wallet`, hoặc bị đè chồng).
     - Đường từ `Nginx` nối thẳng tới `Message Service` (`Chat [HTTP / Socket.IO]`) đi vòng ngang phía bên phải **cắt xuyên sau hộp `Payment DB`** rồi vòng xuống đáy gây hiểu nhầm nghiêm trọng là `Nginx` truy cập `Payment DB`!
     - Đường `User & Trust Service -> AI Service` (`eKYC [HTTP]`) cắt xuyên qua hộp `Catalog Service` và `Order Service`.
     - **Sai kết nối Redis:** Sơ đồ nối `Matching Service -> Redis` (`Cache [Redis]`), nhưng trong mã nguồn **`matching-service` hoàn toàn không dùng Redis**! Trong khi `catalog-service` (cache) và `tracking-service` (cache + Pub/Sub) mới là 2 service dùng Redis thực tế nhưng lại không nối vào Redis.
     - **Thiếu VNPay (Sandbox)** ở ngoài biên (mặc dù §2.3.2 & §6.6 xác nhận Payment tích hợp VNPay Sandbox).
     - `Web App` ghi `"Quản trị và tra cứu dịch vụ"` — đúng với code hiện tại, nhưng mâu thuẫn với Bảng 2.1 (`"cổng người dùng và trang quản trị"`).
     - Mũi tên `Cloudinary` xuất phát từ đường viền hệ thống chung chứ không nối từ `Mobile App` / `API Gateway` / `User & Trust` / `Order` / `Message`.
     - Dùng nhãn `Auth DB`, `User & Trust DB`... `[Container: PostgreSQL]` dễ gây hiểu lầm là 11 container Postgres độc lập thay vì 11 schema trên cùng cụm Supabase PostgreSQL.
6. **Bằng chứng:** `backend/apps/catalog-service/src/catalog-service.module.ts:24`, `backend/apps/tracking-service/src/tracking-service.module.ts:18`, grep `Redis` trong `matching-service/src` (0 kết quả), `backend/apps/payment-service/src/topups/providers/vnpay-topup.provider.ts`, `nginx/handygo.conf:97-143`.
7. **Đề xuất sửa:** Vẽ lại layout thoáng hơn để **tuyệt đối không để đường dây cắt xuyên hộp DB/service**; sửa đường `Redis` nối đúng vào `Catalog Service` và `Tracking Service` (bỏ khỏi `Matching Service`); bổ sung `VNPay Sandbox`; ghi rõ `[Schema: PostgreSQL / Supabase]` và thêm Chú giải (Legend).

### 6.5. Hình 5.3 (`image7.png`) — *Sơ đồ thành phần của Auth Service*
1. **Số hình & caption:** `Hình 5.3. Sơ đồ thành phần của Auth Service.` (`P#244`)
2. **Vị trí:** Chương 5, Mục 5.3 (Mục lục hình ghi trang 32)
3. **Mục đích:** C4 Level 3 (Component Diagram) của `auth-service`.
4. **Điểm đúng:** Phân rã rất sát 8 nhóm component thực tế (`Register & OTP Flow`, `Login & Account Flow`, `Internal Auth API`, `OTP & Email Service`, `Security & Session`, `User-Trust RPC Client`, `Auth Data Access`, `Transactional Outbox`), thể hiện đúng `SMTPS (TLS/465)`, `Poll 3s`, `user.registered`, `RPC: user.auth-status`, `x-internal-secret`, và có chú giải nét liền/nét đứt rõ ràng.
5. **Điểm sai / thiếu:**
   - **Số thứ tự nhảy cóc:** Trước đó là `Hình 5.1`, nhảy thẳng sang **`Hình 5.3`** (không hề có `Hình 5.2`!).
   - **Lỗi xuất ảnh:** Khung nét đứt bao quanh `Auth Service` vẫn còn dính **các dấu `x` selection handle màu xanh của draw.io**!
   - Ghi `Auth Database [Container: PostgreSQL — schema: auth]` — tên schema thực tế là **`auth_service`** (không phải `auth`).
   - Khối caller phía trên chỉ liệt kê `Message, Order & User-Trust` — thực tế `DashboardCustomersController` cũng được `Order`, và `UserContactController` có thể được gọi nội bộ.
6. **Bằng chứng:** `backend/apps/auth-service/prisma/schema.prisma`, `backend/libs/database/src/auth.prisma.service.ts`, `document_dump.txt` `P#244`.
7. **Đề xuất sửa:** Đánh lại số thành `Hình 5.2`, xuất lại ảnh bỏ các dấu `x` xanh, sửa `schema: auth` → `schema: auth_service`.

### 6.6. Hình 5-x (`image8.jpg`) — *Database-per-Service & Kênh tích hợp*
1. **Số hình & caption:** `Hình 5-x: Database-per-Service & Kênh tích hợp` (`P#280`)
2. **Vị trí:** Chương 5, Mục 5.5.1 (Mục lục hình ghi trang 45)
3. **Mục đích:** Chứng minh mỗi service sở hữu schema riêng và chỉ tích hợp qua HTTP nội bộ / RabbitMQ.
4. **Điểm sai / thiếu:**
   - **Caption placeholder:** `Hình 5-x` chưa đánh số.
   - **Kích thước tràn trang nghiêm trọng:** Ảnh đặt độ rộng **`9.11 in`** trong trang A4 dọc chỉ rộng **`6.26 in`** (tràn ~2.85 inch!). Tỉ lệ chữ cực nhỏ khi co lại.
   - **Sai lệch thực tế mã nguồn (2 điểm quan trọng):**
     1. Vẽ `order-service -> catalog-service` là `HTTP nội bộ`, **giấu/bỏ qua việc `order-service` truy vấn SQL thẳng vào schema `catalog_service.services`** (`service-requests.service.ts:94`, `pricing-estimator.service.ts:84`)!
     2. Vẽ `ai-service (Python)` sở hữu `(Redis) AI_REDIS_URL` và nối vào RabbitMQ với nhãn `kyc.reviewing / kyc.failed` — sai với runtime hiện tại của `ai/` (chỉ HTTP stateless).
   - **Thiếu nhiều luồng HTTP nội bộ thực tế:** Thiếu `payment-service <-> wallet-service` rõ ràng (chỉ nối một mũi tên), thiếu `bidding-service -> order-service` / `user-trust-service`, thiếu `matching-service -> user-trust-service`, thiếu `message-service -> auth / bidding / order / api-gateway`.
   - Đường mũi tên nối đến `RabbitMQ` ở mép phải bị xếp chồng sát nhau và gãy khúc khó đọc.
5. **Bằng chứng:** `order-service/src/service-requests/service-requests.service.ts:94`, `ai/app/main.py:103-121`, `backend/deploy/production/services.json`.
6. **Đề xuất sửa:** Đổi caption có số chuẩn, thu kích thước ảnh vừa ≤ `6.26 in` (hoặc xoay trang ngang), sửa luồng `ai-service` thành HTTP nội bộ từ `user-trust`/`order`/`matching`, thể hiện trung thực ngoại lệ SQL đọc `catalog_service.services` (hoặc ghi chú rõ phần ngoại lệ).

### 6.7. Hình 5x (`image9.jpg`) — *Minh chứng không truy vấn chéo cơ sở dữ liệu - Admin Dashboard*
1. **Số hình & caption:** `Hình 5x: Minh chứng không truy vấn chéo cơ sở dữ liệu - Admin Dashboard` (`P#296`)
2. **Vị trí:** Chương 5, Mục 5.5.2 (Mục lục hình ghi trang 48)
3. **Mục đích:** Sequence diagram minh họa cách `DashboardService` tổng hợp số liệu Admin qua 4 API nội bộ thay vì SQL join chéo schema.
4. **Điểm đúng:** Đúng hoàn toàn tinh thần và tên luồng của `DashboardService` (`order_service.orders`, khối `par` gọi 4 service với `INTERNAL_SERVICE_SECRET`).
5. **Điểm sai / thiếu:**
   - **Caption placeholder:** `Hình 5x`.
   - **Kích thước tràn trang:** Đặt rộng **`8.46 in`** trên trang dọc `6.26 in`!
   - **Sai lệch nhỏ về đường dẫn (Path) & HTTP method so với code:**
     - Bước 1 ghi `/api/v1/admin/dashboard/overview` (khớp), nhưng bước 5 ghi `GET /internal/workers-with-bids`, bước 7 ghi `GET /internal/registered-customers`, bước 9 ghi `GET /internal/workers/dashboard-ranking`, bước 11 ghi `GET /internal/services/dashboard-summaries`.
     - Trong mã nguồn `dashboard.service.ts:45-54, 155-303`: tất cả đều có tiền tố `/api/v1`, cụ thể là **`GET /api/v1/internal/admin/dashboard/workers-with-bids`**, **`GET /api/v1/internal/admin/dashboard/registered-customers`**, **`POST /api/v1/internal/workers/dashboard-ranking`** (là **POST** truyền `{ candidates }` chứ không phải `GET`!), và **`GET /api/v1/internal/services/dashboard-summaries`**.
   - Thiếu nhánh xử lý lỗi / fallback nếu một service nội bộ timeout (5s).
6. **Bằng chứng:** `backend/apps/order-service/src/dashboard/dashboard.service.ts:45-303`.
7. **Đề xuất sửa:** Sửa caption thành `Hình 5.x` đúng số, thu chiều rộng ảnh ≤ `6.26 in`, sửa chính xác 4 endpoint nội bộ (đặc biệt đổi bước 9 thành `POST` và bổ sung tiền tố `/api/v1/internal/admin/dashboard/...`).

### 6.8. Hình 5x (`image10.jpeg`) — *Luồng thanh toán / hoàn tiền đảm bảo Idempotency & Ledger*
1. **Số hình & caption:** `Hình 5x: Luồng thanh toán / hoàn tiền đảm bảo Idempotency & Ledger` (`P#310`)
2. **Vị trí:** Chương 5, Mục 5.5.3 (Mục lục hình ghi trang 51)
3. **Mục đích:** Sequence diagram chứng minh cơ chế idempotency và ghi sổ cái nguyên tử giữa `payment-service` và `wallet-service`.
4. **Điểm đúng:** Thể hiện chính xác mô hình `operation_id`, `idempotency_key`, `SELECT wallets FOR UPDATE`, ghi `wallet_transfers` + `wallet_transactions` (`balance_before -> balance_after`) + `outbox_events`, chỉ cập nhật `succeeded/completed` khi nhận `200 OK (status=completed)`, và giữ `processing / needs_review` + retry cùng `operation_id` khi timeout/lỗi.
5. **Điểm sai / thiếu:**
   - **Caption placeholder:** `Hình 5x`.
   - Bước 11 viết `[Yêu cầu bị gọi lặp] -> 11 ROLLBACK - Đọc kết quả đã lưu`: về mặt kỹ thuật chính xác hơn là kiểm tra tồn tại trong tx hoặc bắt `P2002`/trả về bản ghi đã lưu (`findExisting`), không nhất thiết là `ROLLBACK` rồi mới đọc (với `operation_id` trùng, `WalletLedgerService` tra `findUnique` trước khi insert, hoặc bắt `P2002` nếu đua song song rồi đọc lại ngoài tx cũ).
   - Kích thước ảnh dọc rất cao (`5.12in x 8.66in`), cần giữ riêng một trang để không vỡ ngắt trang với caption.
6. **Bằng chứng:** `backend/apps/wallet-service/src/wallet-ledger/wallet-ledger.service.ts:60-240`, `backend/apps/payment-service/src/payment-orders/payment-orders.service.ts:162-255`.
7. **Đề xuất sửa:** Đánh số hình chuẩn; chỉnh mô tả bước 11 thành `"Kiểm tra / phát hiện trùng operation_id → Đọc kết quả đã lưu"`.

### 6.9. Hình 6.x (`image11.png`) — *Biểu đồ tuần tự luồng Đăng ký, Đăng nhập & Refresh Token*
1. **Số hình & caption:** `Hình 6.x. Biểu đồ tuần tự luồng Đăng ký, Đăng nhập & Refresh Token.` (`P#338`)
2. **Vị trí:** Chương 6, Mục 6.1 (Mục lục hình ghi trang 58)
3. **Mục đích:** Mô tả 3 luồng cốt lõi của Auth Service.
4. **Điểm đúng:** Chính xác cao! Đủ các bước `POST /api/v1/auth/register`, `verify-email`, `login`, `refresh`, `x-internal-secret`, `OTP HMAC (10 phút)`, `Outbox poll 3s -> user.registered`, `RPC: user.auth-status (timeout 10s)`, `rate-limit, lockout & bcrypt`, `RS256`, `Gateway xóa x-user-* & gắn x-user-id/roles/permissions`, `CAS xoay vòng hash`, giới hạn 7 ngày tuyệt đối.
5. **Điểm sai / thiếu:**
   - **Caption placeholder:** `Hình 6.x`.
   - Bước 1.2 & 2.2 vẽ `API Gateway -> Auth Service` là `Forward + x-internal-secret, IP` (chính xác), nhưng thiếu luồng `alt` xử lý các nhánh lỗi (`409`, `400`, `422`, `429`, `403`, `401`, `424/503`) ngay trên biểu đồ (chỉ liệt kê ở văn bản `P#343` bên dưới).
   - Ở bước 3.5 ghi `CAS xoay vòng hash (hủy token cũ)`: thực tế `rotateSession` cập nhật ghi đè `refreshTokenHash` mới trên cùng dòng `RefreshSession` (vô hiệu hóa hash cũ bằng `updateMany where refreshTokenHash = hashed and revokedAt is null`), không phải xóa/tạo dòng mới.
6. **Bằng chứng:** `backend/apps/auth-service/src/common/session/session.service.ts:351-371`, `login-flow.service.ts:42-125`, `api-gateway/src/auth/gateway-auth.middleware.ts`.
7. **Đề xuất sửa:** Đánh số `Hình 6.1`, bổ sung ghi chú hoặc nhánh `alt` ngắn gọn cho lỗi phổ biến (`401`/`422`/`429`/`424`).

### 6.10. Hình 6.x (`image12.png`) — *Biểu đồ tuần tự luồng xác thực KYC tài khoản*
1. **Số hình & caption:** `Hình 6.x. Biểu đồ tuần tự luồng xác thực KYC tài khoản.` (`P#346`, đặt nhầm style `OwnerTag` → mất khỏi Danh mục hình!)
2. **Vị trí:** Chương 6, Mục 6.2 (không có trong Danh mục hình)
3. **Mục đích:** Mô tả 3 giai đoạn nộp hồ sơ eKYC bất đồng bộ, AI phân tích và Admin phê duyệt.
4. **Điểm đúng:** Đúng các bước `202 Accepted`, `kyc.job.process`, `prefetch=1`, `POST /internal/v1/identity/analyze (timeout 360s)`, `0.70` threshold (nằm ở AI Service), `3 lần retry` + DLQ, polling `GET /users/me/kyc`, optimistic lock `version` (`409 Conflict`), phát `kyc.completed / kyc.failed` qua Outbox tới Notification.
5. **Điểm sai / thiếu:**
   - **Caption lỗi style & số:** Dùng style `OwnerTag` và placeholder `6.x`.
   - Bước 7 ghi `Giao job từ queue user-trust-kyc-worker` — thực tế `user-trust-service/src/main.ts:15-20` kết nối queue **`user-trust-service`** (`user-trust-kyc-worker` chỉ dùng làm tiền tố tên DLQ `user-trust-kyc-worker.dlq.event`).
   - Bước 13 ghi `GET /users/me/kyc hoặc /jobs/jobId`: thiếu tiền tố `/api/v1` và cần kiểm tra đường dẫn thực tế của polling job (`users/me/kyc` vs `jobs/:jobId` — `kyc.controller.ts` dùng `/api/v1/users/me/kyc`).
   - Thiếu bước `15` đi qua **API Gateway** (trên hình vẽ Admin bắn thẳng mũi tên dài vào `User & Trust Service` dù nhãn ghi `(qua Gateway)`).
6. **Bằng chứng:** `backend/apps/user-trust-service/src/main.ts:15-20`, `kyc/kyc.constants.ts:2-4`, `kyc/kyc-worker.service.ts:20-272`, `ai/app/domains/identity/core/config.py:54`.
7. **Đề xuất sửa:** Đổi style caption sang `pictureSub`, đánh số chuẩn (`Hình 6.2`), sửa tên queue nhận việc thành `user-trust-service` và nắn mũi tên bước 15 đi qua `API Gateway`.

### 6.11. Hình 6.x (`image13.png`) — *Biểu đồ tuần tự luồng đăng ký dịch vụ*
1. **Số hình & caption:** `Hình 6.x. Biểu đồ tuần tự luồng đăng ký dịch vụ` (`P#347`, đặt nhầm style `OwnerTag` → mất khỏi Danh mục hình!)
2. **Vị trí:** Chương 6, Mục 6.2
3. **Mục đích:** Mô tả bước thợ nộp đơn đăng ký chuyên môn/khu vực và Admin duyệt.
4. **Điểm đúng:** Tên sự kiện `worker.service_registration.approved / rejected`, `expectedVersion`, tạo `offerings` & `service_areas` + Outbox là **chính xác**.
5. **Điểm sai / thiếu:**
   - **Quá sơ sài, thiếu actor & bước xác thực:** Không có `API Gateway` (vẽ Thợ và Admin gọi trực tiếp `User & Trust Service`), không thể hiện kiểm tra điều kiện tiên quyết (thợ đã KYC hay chưa, `Catalog Service` kiểm tra `serviceId` hợp lệ hay không), không có phản hồi HTTP (`201 Created`, `200 OK`, `409 Conflict` khi sai `expectedVersion`), không có dấu `alt` cho nhánh từ chối hoặc lỗi.
   - Caption sai style `OwnerTag` và placeholder `6.x`.
6. **Bằng chứng:** `backend/apps/user-trust-service/src/user-trust-service.controller.ts:720-872, 1369-1429`, `user-trust-service.service.ts:3362-3629`.
7. **Đề xuất sửa:** Bổ sung `API Gateway`, nhánh lỗi `409 Conflict` / kiểm tra `expectedVersion`, phản hồi HTTP và đổi style caption về `pictureSub`.

### 6.12. Hình 6.x (`image14.png`) — *Sơ đồ tuần tự tra cứu danh mục và tìm kiếm dịch vụ*
1. **Số hình & caption:** `Hình 6.x Sơ đồ tuần tự tra cứu danh mục và tìm kiếm dịch vụ` (`P#350`)
2. **Vị trí:** Chương 6, Mục 6.3 (Mục lục hình ghi trang 61)
3. **Mục đích:** Minh họa luồng `GET /categories` và `GET /services` kèm cơ chế cache Redis 300s.
4. **Điểm đúng:** Đúng cấu trúc Cache-Aside (`Kiểm tra cache -> [Có dữ liệu] trả kết quả -> [Không có dữ liệu] truy vấn DB -> lưu cache 300s`).
5. **Điểm sai / thiếu:**
   - **Caption placeholder:** `Hình 6.x`.
   - Đường dẫn thiếu tiền tố `/api/v1` (`GET /categories`, `GET /services`).
   - Bỏ sót việc **`GET /categories` cũng dùng Redis cache (300s)** và **endpoint chi tiết (`/:id`) dùng TTL 3600s**!
   - Thiếu nhánh xử lý lỗi khi **Redis mất kết nối (fail-open sang PostgreSQL)** — dù đây là tính năng được mô tả trong QS-1 (§10.2)!
   - Hộp `Mobile/Web` viết chung, trong khi Web hiện có trang `/services` nhưng luồng chính phục vụ đặt dịch vụ là Mobile App.
6. **Bằng chứng:** `backend/apps/catalog-service/src/categories/categories.service.ts:108-231`, `services/services.service.ts:148-259`, `libs/redis/src/redis.service.ts:54-113`.
7. **Đề xuất sửa:** Đánh số hình chuẩn, thêm `/api/v1/`, bổ sung cache cho `/categories` và nhánh fallback khi Redis lỗi.

### 6.13. Hình 6.x (`image15.png`) — *Tạo yêu cầu dịch vụ và matching ứng viên (bị sai caption!)*
1. **Số hình & caption:** Caption hiện tại ghi **`Hình 6.x Sơ đồ tuần tự tra cứu danh mục và tìm kiếm dịch vụ`** (`P#353`, style `OwnerTag`!) — **COPY NHẦM 100% CAPTION CỦA MỤC 6.3!**
2. **Vị trí:** Chương 6, Mục 6.4 (*Tạo yêu cầu dịch vụ và matching ứng viên*)
3. **Mục đích:** Mô tả 4 giai đoạn: Tạo nháp & công bố `ServiceRequest`, kích hoạt song song Matching/Bidding/Tracking, lọc 7 tiêu chí & AI Ranking Top 20/Top 5, và Gateway BFF tổng hợp `GET /requests/:id/candidates`.
4. **Điểm đúng:** Rất sát mã nguồn! Chính xác các mốc `biddingClosesAt=24h`, `selectionExpiresAt=48h`, `service_request.published`, 7 điều kiện cứng, tối đa 100 ứng viên gửi AI (`topN=20`), `RuleBasedFallbackRanker`, lưu Top 20 nhưng `displayLimit=5`, `matching.completed` & `matching.eligible_workers.ready`, và `CandidatesAggregationService` gọi song song Bidding + Matching rồi gọi User-Trust làm giàu Top 5.
5. **Điểm sai / thiếu:**
   - **Lỗi nghiêm trọng ở Caption:** Copy nhầm tên Hình 6.3 (`tra cứu danh mục và tìm kiếm dịch vụ`) và gắn style `OwnerTag` nên bị loại khỏi Danh mục hình.
   - Bước 2 vẽ `Order Service` gọi thẳng `AI Service` (`AI -> Catalog -> 150k-350k`): thực tế `PricingEstimatorService` đọc **PostgreSQL `"catalog_service"."services"` trước rồi mới gọi `POST /internal/ai/pricing/estimate`**, sau đó mới fallback về giá Catalog / 150k–350k.
   - Đường dẫn ở bước 1, 4, 14 thiếu tiền tố `/api/v1/`.
   - Bước 16a/16b không ghi rõ xử lý **trả từng phần (`partial: true`)** khi một trong hai dịch vụ lỗi hoặc timeout, và việc Matching trả `404` được Gateway ánh xạ thành `status: 'processing'`.
6. **Bằng chứng:** `order-service/src/service-requests/services/pricing-estimator.service.ts:80-166`, `api-gateway/src/candidates/candidates-aggregation.service.ts:26-233`, `document_dump.txt` `P#351–353`.
7. **Đề xuất sửa:** Sửa ngay caption thành *"Hình 6.x. Sơ đồ tuần tự tạo yêu cầu dịch vụ và matching ứng viên"* với style `pictureSub`; thêm `/api/v1/` và điều chỉnh bước 2 thể hiện đúng thứ tự `Catalog DB -> AI -> Fallback`.

### 6.14. Hình 6.x (`image16.png`) — *Sơ đồ tuần tự vòng đấu giá, thương lượng, tạo order*
1. **Số hình & caption:** `Hình 6.x Sơ đồ tuần tự vòng đấu giá, thương lượng, tạo order.` (`P#356`, đặt nhầm style `OwnerTag` → mất khỏi Danh mục hình!)
2. **Vị trí:** Chương 6, Mục 6.5
3. **Mục đích:** Mô tả quá trình Thợ báo giá/sửa/rút, Khách tạo/thương lượng `BookingProposal`, Thợ chấp nhận tạo `Order` nguyên tử, và xử lý quá hạn.
4. **Điểm đúng:** Chính xác cao đối với luồng `POST /requests/:id/bids`, `PATCH /bids/:id`, `POST /bids/:id/withdraw` (CAS `version`), anti-sniping 2p ở 30s cuối, `POST /booking-proposals` kiểm tra fail-closed 3s sang Bidding/Matching, `request-changes` & `supersedesProposalId`, `POST /booking-proposals/:id/accept` khóa nguyên tử trong 1 transaction (tạo Order, `superseded` proposal khác, `max 3 đơn`, `cách lịch 60p`), scheduler 15s (Bidding) và 60s (Order).
5. **Điểm sai / thiếu:**
   - **Sai thứ tự số bước ở Giai đoạn 2:** Bước **`9. Xác thực nguồn Bid/Matching hợp lệ (3s, fail-closed)`** bị vẽ **TRƯỚC** bước **`8. POST /booking-proposals`**, và vẽ lặp lại thành 2 mũi tên số 9 (một từ Gateway → Bidding, một từ Order → Bidding)! Trong mã nguồn, `Order Service` (`BookingProposalsService.create`) là bên gọi nội bộ sang `Bidding`/`Matching`, **không phải** `API Gateway` gọi bước 9!
   - **Tên sự kiện sai/không tồn tại ở code:**
     - Bước 19 ghi `Outbox phát order.created & booking_proposal.finalized`: thực tế `OrdersService.acceptProposal` (`orders.service.ts:346`) **chỉ phát `order.created`**, không phát `booking_proposal.finalized`.
     - Bước 24 ghi `quá 24h -> bidding_closed`: tên sự kiện thực tế là **`service_request.bidding_closed`** (`order-deadline-scheduler.service.ts:115`).
     - Bước 25 ghi `booking_proposal.rejected` cho nhánh `reject/withdraw/expired`: thực tế `withdraw` không phát sự kiện, còn `reject` mới phát `booking_proposal.rejected`.
   - Bước 24 ghi `quá 48h -> Request & Proposal expired`: cần lưu ý `BookingProposal` hết hạn theo `ServiceRequest.selectionExpiresAt` chứ không có thuộc tính `expiresAt` độc lập được scheduler quét riêng.
   - Caption sai style `OwnerTag` và placeholder `6.x`.
6. **Bằng chứng:** `order-service/src/booking-proposals/booking-proposals.service.ts:150`, `orders/orders.service.ts:346`, `order-deadline-scheduler.service.ts:115, 201`.
7. **Đề xuất sửa:** Xóa mũi tên số 9 thừa từ Gateway → Bidding, đánh lại số bước 8–9 theo đúng thứ tự; bỏ `booking_proposal.finalized` ở bước 19; sửa `bidding_closed` → `service_request.bidding_closed`; đổi style caption sang `pictureSub`.

### 6.15. Hình 6x (`image17.jpg`) — *Sequence thanh toán và cập nhật Wallet ledger*
1. **Số hình & caption:** `Hình 6x: Sequence thanh toán và cập nhật Wallet ledger` (`P#380`)
2. **Vị trí:** Chương 6, Mục 6.6 (Mục lục hình ghi trang 77)
3. **Mục đích:** Biểu diễn 2 luồng thanh toán `Point` và `Cash` sau khi đơn hàng hoàn tất, cùng đối soát khi timeout/lỗi.
4. **Điểm đúng:** Đúng hoàn toàn nghiệp vụ cốt lõi: kiểm tra `status=completed`, tra cứu `operationId` khi timeout, chỉ đánh dấu `succeeded` sau khi Wallet commit, tách 3 bút toán (trừ khách, cộng thợ, cộng nền tảng) cho Point; với Cash thì ghi `commission_receivables` và cố thu hoa hồng từ ví thợ, thiếu thì để trạng thái `due`, phát `payment.succeeded` qua Outbox để Order cập nhật `payment_state`.
5. **Điểm sai / thiếu:**
   - **Caption placeholder:** `Hình 6x`; ảnh rộng **`6.68 in`** tràn lề trang dọc (`6.26 in`).
   - Bước 1–3: Tên sự kiện viết hoa `Order.completed` (trong code là **`order.completed`**) và ghi *"Tạo payment.pending, chụp giá và mức hoa hồng"* khi nhận `order.completed`: thực tế `OrderEventsService.onCreated` **tạo trước `Payment(pending)` và chụp hoa hồng ngay khi nhận `order.created`**; khi nhận `order.completed`, Payment mới mở khóa (`orderCompletedAt`) và phát sự kiện `payment.pending`!
   - Thiếu `API Gateway` trung gian ở bước 4, 5, 13 (trình bày mang tính logic service-to-service, cần ghi chú).
   - Tiêu đề hình nói *"cập nhật Wallet ledger"* nhưng không thể hiện luồng hoàn tiền (Refund) dù Mục 6.6 bao gồm cả hoàn tiền.
6. **Bằng chứng:** `payment-service/src/order-events/order-events.service.ts:68-103`, `payment-orders/payment-orders.service.ts:87-255`.
7. **Đề xuất sửa:** Đánh số hình chuẩn, thu nhỏ chiều rộng ≤ `6.26 in`, sửa `Order.completed` → `order.completed`, làm rõ thời điểm tạo bản ghi `Payment` (`order.created`) vs thời điểm mở thanh toán (`order.completed`).

### 6.16. Hình 6.x (`image18.png`) — *Sơ đồ tuần tự khởi tạo hội thoại và thiết lập kết nối*
1. **Số hình & caption:** `Hình 6.x. Sơ đồ tuần tự khởi tạo hội thoại và thiết lập kết nối` (`P#397`)
2. **Vị trí:** Chương 6, Mục 6.7 (Mục lục hình ghi trang 80)
3. **Mục đích:** Mô tả luồng REST tạo hội thoại và Socket.IO handshake + join phòng.
4. **Điểm đúng:** Thể hiện đúng xác thực qua `Auth / Bidding / Order`, trả `conversationId`, `Socket connect (JWT)`, gọi kiểm tra phiên (`Xác thực phiên`), trả `Connected` / `connect_error`, và `conversation.join` với `ACK sau kiểm tra quyền đọc`.
5. **Điểm sai / thiếu:**
   - **Caption placeholder:** `Hình 6.x`.
   - Gộp 3 service khác vai trò thành 1 lifeline `Auth / Bidding / Order` làm mờ trách nhiệm: khởi tạo hội thoại (`POST /api/v1/conversations`) hỏi Bidding/Order (và Catalog nếu cần), còn `Socket connect` chỉ xác thực JWT cục bộ + hỏi **`Auth Service`** (`POST /api/v1/internal/auth/chat-session`), không hỏi Bidding/Order lúc connect.
   - Ghi `Tạo hội thoại (bidId)` hơi hẹp vì `CreateConversationDto` hỗ trợ ngữ cảnh theo `serviceRequestId`/`bidId`/`orderId` tùy luồng; đồng thời thiếu bước `Nginx` chuyển tiếp trực tiếp tới `Message Service` (VPS4) dù Chương 7 nhấn mạnh điểm này.
6. **Bằng chứng:** `message-service/src/message.controller.ts:80-141`, `identity.ts:12-33`, `authority.ts:179-212`, `realtime.ts:47-163`.
7. **Đề xuất sửa:** Đánh số chuẩn; tách lifeline `Auth Service` khỏi `Bidding / Order` (hoặc chú thích rõ bên nào xử lý bước nào).

### 6.17. Hình 6.x (`image19.png`) — *Sơ đồ tuần tự gửi, nhận tin nhắn*
1. **Số hình & caption:** `Hình 6.x. Sơ đồ tuần tự gửi, nhận tin nhắn` (`P#399`)
2. **Vị trí:** Chương 6, Mục 6.7 (Mục lục hình ghi trang 81)
3. **Mục đích:** Mô tả gửi tin nhắn qua Socket.IO kèm chống trùng, Outbox, trạng thái đọc và tải bù offline.
4. **Điểm đúng:** Đúng tên sự kiện `message.send (clientMessageId)`, `message.new`, `message.read.updated`, ghi nhận `outbox_events` cùng giao dịch PostgreSQL, ACK thành công/lỗi và ghi chú retry với cùng `clientMessageId`.
5. **Điểm sai / thiếu:**
   - **Caption placeholder:** `Hình 6.x`.
   - Khung `alt` chỉ có nhánh `[Yêu cầu hợp lệ]` và `[Không hợp lệ hoặc lưu thất bại]` nhưng lại lồng cả hành động `Cập nhật trạng thái đọc` (của Người nhận) vào cùng khối `[Yêu cầu hợp lệ]` của Người gửi — về mặt ngữ nghĩa UML, việc đọc tin nhắn là sự kiện bất đồng bộ tách biệt (`message.read`), không nằm trong khối rẽ nhánh gửi tin nhắn!
   - Thiếu bước `Message Service` kiểm tra cache 60s (`recentMessages`) trước khi ghi PostgreSQL, và thiếu bước Outbox phát `message.created` lên RabbitMQ tới `Notification Service` (để gửi Push cho người nhận khi offline).
6. **Bằng chứng:** `message-service/src/message.service.ts:391-522, 677-780`, `realtime.ts:163-228`, `broker.ts:108-158`.
7. **Đề xuất sửa:** Tách luồng `message.read` thành một khối `opt`/nhánh riêng sau `message.new`; bổ sung kiểm tra cache 60s và mũi tên Outbox → RabbitMQ → Notification cho tin nhắn offline.

### 6.18. Hình 7x (`image20.jpg`) — *Sơ đồ triển khai HANDYGO*
1. **Số hình & caption:** `Hình 7x: Sơ đồ triển khai HANDYGO.` (`P#409`)
2. **Vị trí:** Chương 7, Mục 7.1 (Mục lục hình ghi trang 83)
3. **Mục đích:** UML Deployment Diagram cho cụm 4 VPS Azure + Vercel + các dịch vụ ngoài.
4. **Điểm đúng:** Đúng tên và vị trí toàn bộ 12 service trên VPS1–VPS4, đúng cơ chế `Nginx - TLS` -> `API Gateway` -> `VPS2/VPS3` (WireGuard) và `Nginx -> VPS4` (WireGuard - REST / WebSocket), đúng tên 9 dịch vụ ngoài (`Supabase PostgreSQL`, `CloudAMQP RabbitMQ`, `Upstash Redis`, `Azure Container Apps - AI`, `Cloudinary`, `Mapbox`, `FCM`, `Gmail SMTP`, `VNPay Sandbox`).
5. **Điểm sai / thiếu:**
   - **Caption placeholder:** `Hình 7x`; ảnh rộng **`6.39 in`** tràn nhẹ lề `6.26 in`.
   - **Thiếu luồng gọi chéo ngang hàng giữa các VPS qua WireGuard:** Chỉ vẽ mũi tên từ `VPS1` đi `VPS2/3/4`, bỏ sót việc `VPS2`/`VPS3`/`VPS4` cũng gọi ngược về `VPS1` (`Auth`/`User-Trust`) hoặc gọi nhau (`Message` → `Order`/`Bidding`/`Catalog`) qua `10.77.0.x` (dù văn bản `P#407` và `services.json` đều xác nhận có các luồng này!).
   - **Gom toàn bộ 9 dịch vụ ngoài vào 1 hộp lớn chung** với đường nối từ khung `Azure - Docker Compose`: dễ hiểu nhầm rằng `Mobile App` đi qua VPS để tới `Mapbox`, hoặc mọi VPS đều gọi `VNPay`/`FCM`/`Gmail`.
6. **Bằng chứng:** `backend/deploy/production/services.json:14-203`, `compose.production.yml:59-175`, `nginx/handygo.conf:97-143`.
7. **Đề xuất sửa:** Đánh số chuẩn (`Hình 7.1`), thu kích thước ≤ `6.26 in`, thêm mũi tên WireGuard ngang hàng (hoặc đường bus WireGuard `10.77.0.0/24` kết nối cả 4 VPS), và tách các hệ thống ngoài mà Client gọi trực tiếp (`Mapbox`, `Cloudinary` video) khỏi nhóm Backend/VPS.

### 6.19. Hình 71 (`image21.jpg`) — *Luồng truy cập từ người dùng tới ứng dụng và backend*
1. **Số hình & caption:** `Hình 71: Luồng truy cập từ người dùng tới ứng dụng và backend.Quy trình CI/CD` (`P#424`)
2. **Vị trí:** Chương 7, Mục 7.2 (Mục lục hình ghi trang 86)
3. **Mục đích:** Mô tả phân vùng mạng & đường đi của request từ client qua Nginx/Gateway/WireGuard tới dịch vụ ngoài.
4. **Điểm đúng:** Phân biệt chính xác `Docker network nội bộ` (Nginx → Gateway), `Docker DNS cùng VPS` (Gateway → services trên VPS1), `WireGuard - IP riêng` (Gateway → VPS2/3, Nginx → VPS4), và `TLS / kết nối cloud theo cấu hình`.
5. **Điểm sai / thiếu:**
   - **Lỗi caption nghiêm trọng:** Đánh số sai thành **`Hình 71`** (do trường `STYLEREF 1 \s` + `SEQ` nối liền thiếu dấu chấm giữa Chương `7` và số `1`!), và **dính liền tiêu đề của Mục 7.3** (`...và backend.Quy trình CI/CD`)!
   - Trên `Nginx -> API Gateway` thiếu ghi chú **SSE** (trong khi nhánh sang `Message Service` ghi `REST / WebSocket`).
   - Bỏ sót `AI Service` (hoặc gộp chung vào `"Dịch vụ managed bên ngoài"`, không chính xác vì AI Service tự quản lý trên Azure Container Apps chứ không phải managed SaaS như Supabase/Upstash).
6. **Bằng chứng:** `document_dump.txt` `P#424`, `nginx/handygo.conf:71-143`, `backend/deploy/production/compose.production.yml`.
7. **Đề xuất sửa:** Sửa caption thành `Hình 7.2. Luồng truy cập từ người dùng tới ứng dụng và backend`; bỏ chữ `"Quy trình CI/CD"` dính đuôi; thêm nhãn `REST / SSE` trên luồng tới API Gateway.

### 6.20. Hình 7x (`image22.jpg`) — *Luồng phát hành backend Production*
1. **Số hình & caption:** `Hình 7x: Luồng phát hành backend Production theo workflow và script điều phối hiện có.` (`P#442`)
2. **Vị trí:** Chương 7, Mục 7.3 (Mục lục hình ghi trang 90)
3. **Mục đích:** Lưu đồ pipeline CI/CD của Backend từ PR tới phát hành Production.
4. **Điểm đúng:** Phản ánh chính xác từng giai đoạn của `pr-ci.yml` và `backend-production.yml` + `orchestrate.py`: `PR vào main` → `CI: lint, typecheck, test, build` → `Lưu bằng chứng CI` (`record-ci-proof.py`) → `Merge` → `release` → `Preflight và xác minh nguồn CI` → `Build Docker image` → `Push lên GHCR theo digest` → `Deploy tuần tự VPS4 → VPS3 → VPS2 → VPS1` → `Health check + HTTPS smoke test` → `Commit` / `Rollback / recovery nếu tương thích`.
5. **Điểm sai / thiếu:**
   - **Caption placeholder:** `Hình 7x`.
   - Trong khối `Giai đoạn 3: Xác minh`, thiếu bước **chờ ổn định `soak 20s` và re-verify** sau `HTTPS smoke test` (trong `orchestrate.py:364-367`, `public_smoke` chạy xong sẽ `time.sleep(20)` rồi gọi `verify` lần 2 trên cả 4 VPS trước khi `commit`, và chính QS-4 ở Chương 10 cũng nhắc tới *"20 giây theo dõi ổn định"*!).
   - Chữ `"Không"` trên mũi tên nhánh Rollback bị đường kẻ cắt ngang.
6. **Bằng chứng:** `.github/workflows/backend-production.yml`, `backend/deploy/production/orchestrate.py:360-372`.
7. **Đề xuất sửa:** Đánh số `Hình 7.3`, bổ sung bước `Chờ ổn định 20s (soak) & tái kiểm tra`, chỉnh vị trí nhãn `"Không"` tránh bị đường nối gạch ngang.

### 6.21. Hình 10.1 (`image23.png`) — *Cây chất lượng (Quality Tree)*
1. **Số hình & caption:** `Hình 10.1. Cây chất lượng (Quality Tree) và mức ưu tiên của hệ thống HandyGo` (`P#503`)
2. **Vị trí:** Chương 10, Mục 10.1 (Mục lục hình ghi trang 108)
3. **Mục đích:** Trực quan hóa 5 thuộc tính chất lượng ưu tiên từ #1 đến #5 cùng các lá (tactical refinements).
4. **Điểm đúng:** Thứ tự ưu tiên (#1 Bảo mật → #2 Tin cậy & Nhất quán → #3 Thời gian đáp ứng → #4 Vận hành & Khôi phục → #5 Khả năng bảo trì) khớp hoàn toàn Bảng 1.2 (§1.3), văn bản §10.1, và 5 kịch bản QS-1..QS-5 (§10.2). Các số cụ thể (`15 giây`, `5 giây`, `30 giây`, `12 dịch vụ`, `8 thư viện lõi`, `273+ file kiểm thử`) đều khớp mã nguồn/cấu hình hiện tại (`healthcheck interval: 30s` trong `compose.production.yml:24`, 12 dịch vụ trong `services.json`, 8 thư viện trong `libs/`, 279 file `.spec.ts` backend).
5. **Điểm sai / thiếu:**
   - Nút gốc ghi `HandyGo (PBL6)` — đúng bối cảnh môn học, nhưng **mâu thuẫn trực tiếp với Header trang bìa đầu tài liệu ghi `PBL5: DỰ ÁN KỸ THUẬT MÁY TÍNH`**!
   - Nhánh 2 viết *"Chặn trùng báo giá, ghi đè khi sửa cùng lúc"*: diễn đạt hơi ngược nghĩa ("chặn trùng báo giá, **ngăn** ghi đè khi sửa cùng lúc" mới chuẩn).
   - Nhánh 4 ghi *"kiểm tra sức khỏe mỗi 30 giây"*: đúng với `docker-compose` container healthcheck (`interval: 30s`), nhưng dễ nhầm với `soak 20s` khi deploy hoặc `reconciler 15s`.
6. **Bằng chứng:** `backend/deploy/production/compose.production.yml:24`, `backend/nest-cli.json`, `document_dump.txt` `TBL#157`, `P#501–503`.
7. **Đề xuất sửa:** Sửa cụm `"ghi đè khi sửa cùng lúc"` → `"chống ghi đè khi sửa cùng lúc"`; đồng bộ tên học phần trên Header đầu báo cáo.

### 6.22. Kiểm định các Bảng số liệu chính
- **Bảng tổng hợp số bảng & số dòng theo schema (§8.3 `TBL#473`):**
  - Cột `Bảng nghiệp vụ` (tổng **94** trên **11 schema**) khớp **100% VERIFIED** với 11 tệp `schema.prisma`.
  - Cột `Số dòng ước lượng` (tổng **5.153**) là **UNVERIFIABLE** từ kho mã nguồn (phải đối chiếu trực tiếp Supabase Production). Bảng này chưa có tiêu đề `Bảng 8.2` (`TableCaption`) nên bị sót khỏi Danh mục bảng.
- **Bảng 10.1 (`TBL#540`) — Tổng hợp kịch bản chất lượng:**
  - `QS-1`..`QS-5`: Cơ chế thiết kế đều **VERIFIED** (trừ chi tiết lần 5 đăng nhập sai trả `422` rồi lần 6 mới trả `429`), riêng các số liệu đo đạc `71/71`, `104/104`, `36 unit`, `50/50`, `0% lỗi`, `100%` thiếu bằng chứng log/commit đính kèm (`UNVERIFIABLE`), còn `SSE cục bộ: p50 = 85–180 ms` là **CONTRADICTED** (nguồn ghi là ước tính kết hợp mạng di động giả định, không phải đo cục bộ).

---

## 7. KIỂM ĐỊNH ĐỊNH DẠNG TÀI LIỆU (DOCUMENT FORMATTING REVIEW)

| Hạng mục định dạng | Thực trạng trong `KTHDV.docx` | Đánh giá & Tác động |
| :--- | :--- | :--- |
| **Header & Footer / Số trang** | • `header1.xml` (`Sect#0`): **`PBL5: DỰ ÁN KỸ THUẬT MÁY TÍNH`** (sai học phần!).<br>• `header2.xml` (`Sect#1`): `KIẾN TRÚC HƯỚNG DỊCH VỤ`.<br>• `footer2.xml` (`Sect#1`): có trường `PAGE` (bắt đầu lại từ `1` tại Chương 5.1!).<br>• **`Sect#2` (`P#236` trang ngang) và `Sect#3` (`FINAL_SECT#561` từ §5.2 đến hết Ch.12): `hdrs=0, ftrs=0` — KHÔNG CÓ HEADER, KHÔNG CÓ FOOTER, KHÔNG CÓ SỐ TRANG!** | **LỖI NGHIÊM TRỌNG:** Người đọc mất hoàn toàn định hướng trang từ trang ~26 đến trang 116; trang bìa mang tên `PBL5`. |
| **Phân cấp Heading & Viết hoa** | Hệ thống dùng lẫn `Heading1`, `Heading2`, `Heading3`, `heading0`, `subheading`. `Heading1` viết hoa không đồng nhất: `GIỚI THIỆU VÀ MỤC TIÊU` (ALL CAPS) vs `giải pháp kiến trúc`, `cấu trúc hệ thống`, `triển khai hệ thống` (chữ thường toàn bộ) vs `RỦI RO VÀ hạn chế KỸ THUẬT` (lẫn lộn). | Thiếu chuyên nghiệp, ảnh hưởng trực tiếp tới Mục lục tự động (`TOC` hiển thị nguyên trạng chữ thường/lẫn lộn). |
| **Mục lục (TOC) & Số trang** | Dùng trường `TOC \o "1-3" \h \z \t "heading22,3"` liệt kê số trang 1–116. Vì số trang thực tế bắt đầu lại từ `1` ở `Sect#1` (Chương 5.1? Thực ra `Sect#1` nằm ở `P#234` ngay trước Hình 5.1, `pgNumType start=1`!), rồi mất hẳn footer từ `Sect#2`, số trang hiển thị khi mở/in thực tế sẽ **lệch hoàn toàn** so với Mục lục (trang 116 trong TOC là cache cũ chưa update sau khi chèn section break!). | Cần sửa section break + số trang rồi **Update Entire Table** cho TOC, Danh mục hình và Danh mục bảng. |
| **Đánh số Hình & Bảng** | • Hình: 10 caption còn placeholder (`5-x`, `5x`, `6.x`, `6x`, `7x`), 1 caption lỗi trường (`Hình 71`), 1 nhảy số (`5.1 → 5.3`), 4 hình dùng style `OwnerTag` nên **bị sót khỏi Danh mục hình** (Danh mục chỉ có 17 hình thay vì 21 hình).<br>• Bảng: 6 bảng dùng style `OwnerTag` (`Bảng: ...`) + 1 bảng `Bảng 5.x` + 6 bảng không có caption (`TBL#373/375`, `TBL#415`, `TBL#418`, `TBL#421`, `TBL#473`, `TBL#476`) → bị thiếu trong Danh mục bảng. `DANH MỤC HÌNH ảnh` viết hoa/thường lệch. | Mất tính truy xuất (traceability) của báo cáo kỹ thuật. |
| **Font chữ & Cỡ chữ** | Style `Normal` định nghĩa `26 half-pt` (**13 pt**), `docDefaults` là `24 half-pt` (**12 pt**), `Param` kế thừa `Normal` (`13 pt`) nhưng nhiều đoạn bị override trực tiếp về `sz=24` (`12 pt`), `sz=19` (`9.5 pt`), `sz=28` (`14 pt`), `sz=30` (`15 pt`). Font bị trộn giữa `Times New Roman`, `Calibri`, `majorBidi`, `minorHAnsi`, `Wingdings`. | Không đồng nhất cỡ chữ giữa các đoạn thân bài cùng cấp (12pt vs 13pt vs 9.5pt ở `P#408`). |
| **Lề trang (Margins) & Giãn dòng** | • Trang bìa (`Sect#0`): A4 (`11906 x 16838 dxa`), Lề trái `1701 dxa` (3.0 cm), Phải/Trên/Dưới `1134 dxa` (2.0 cm).<br>• Thân bài (`Sect#1,3`): Lề phải tăng lên `1197 dxa` (2.11 cm), Footer `397 dxa` (0.7 cm — hơi sát mép dưới!).<br>• Giãn dòng: `Param`/`Heading` là `360` (`1.5 lines`), `Normal` là `288` (`1.2 lines`). | Lề ổn theo chuẩn luận văn VN (trái 3cm, trên/dưới/phải 2cm), nhưng `footer=397` hơi thấp và `1.2` vs `1.5` line spacing bị xen kẽ. |
| **Tràn bảng (Table Overflow)** | Vùng in khả dụng trang A4 dọc là `11907 - 1701 - 1197 = 9009 dxa` (`6.26 in`). Có **5 bảng vượt lề phải**: `TBL#418` (**9819 dxa**, tràn ~1.43 cm), `TBL#421` (**9504 dxa**, tràn ~0.87 cm), `TBL#319` & `TBL#321` (**9445 dxa**, tràn ~0.77 cm), `TBL#498` (**9067 dxa**). Ngoài ra `TBL#361` (Bảng trạng thái báo giá) có `gridCols` bất thường gồm 13 cột mảnh (`78 dxa`) dù chỉ có 5 cột dữ liệu. | Bị lòi lề phải khi xuất PDF/in ấn. |
| **Tràn ảnh & Khả năng đọc** | Trên vùng in dọc `6.26 in`: **`image8.jpg` rộng `9.11 in`**, **`image9.jpg` rộng `8.46 in`**, **`image17.jpg` rộng `6.68 in`**, **`image20.jpg` rộng `6.39 in`**. Riêng `image8.jpg` và `image9.jpg` tràn ra ngoài mép giấy phải hơn 5–7 cm! | Chữ và chi tiết sơ đồ bị cắt xén nếu không thu gọn hoặc xoay trang ngang (`landscape`). |
| **Ngắt trang (Page Breaks)** | Lạm dụng ngắt trang thủ công (`[PAGE_BREAK]`) ở giữa các phần bảng (`P#314, 316, 318, 320, 374`) và trước nhiều hình, dẫn đến các trang trống nửa trang; đặc biệt `TBL#373` và `TBL#375` là 1 bảng bị chẻ đôi bởi `[PAGE_BREAK]` làm nửa sau mất hàng tiêu đề bảng! | Gây rời rạc bố cục và đứt mạch bảng dữ liệu. |

---

## 8. BẢNG TỔNG HỢP PHÁT HIỆN (CONSOLIDATED FINDINGS)

### Nhóm CRITICAL (6 phát hiện)

| ID | Mức độ | Chương / Mục (Trang TOC) | Trích dẫn / Hình / Bảng gốc | Mô tả vấn đề | Tác động | Bằng chứng mã nguồn / XML | Đề xuất sửa | Độ tin cậy |
| :--- | :---: | :--- | :--- | :--- | :--- | :--- | :--- | :---: |
| **CRIT-01** | **CRITICAL** | Bảng phân công (tr.1), §5.5 (tr.43), §7.2 (tr.86), Ch.11 (tr.112), TLTK (tr.116) | `TBL#19`, `P#258–260`, `P#425–427`, `P#542–550`, `P#559–560`, `P#333, P#335, P#392` | Chương 11 và Tài liệu tham khảo rỗng hoàn toàn; Bảng phân công trống cột nhiệm vụ; sót 8 đoạn `Guide`, 14 `OwnerTag` và 3 ghi chú người duyệt (có lỗi gõ `c mnnnnnnnnhỉ`). | Báo cáo chưa hoàn thiện về mặt học thuật, không đủ điều kiện nộp/bảo vệ. | `word/document.xml`: `TBL#19`, `P#258–260`, `P#425–427`, `P#542–560`. | Hoàn thiện nội dung Ch.11 (Risk Register & Tech Debt), viết TLTK, điền Bảng phân công và xóa sạch toàn bộ `Guide`, `OwnerTag`, ghi chú review. | High |
| **CRIT-02** | **CRITICAL** | §5.4 (tr.34) vs §5.5.1–5.5.2 (tr.44–48), §12.2 (tr.114), Hình 5-x | `P#262`, `P#292`, `TBL#255` dòng 16, `image8.jpg` | §5.5.1–5.5.2 & §12.2 khẳng định tuyệt đối không service nào truy vấn SQL chéo schema; trong khi §5.4 và mã nguồn `order-service` truy vấn raw SQL thẳng vào `"catalog_service"."services"`. | Tự mâu thuẫn kiến trúc cốt lõi (Database-per-Service) và che lấp sự thật triển khai trong sơ đồ `image8.jpg`. | `backend/apps/order-service/src/service-requests/service-requests.service.ts:94`; `pricing-estimator.service.ts:84`. | Thống nhất trong §5.5 và `image8.jpg`: thừa nhận đây là ngoại lệ kỹ thuật có kiểm soát (read-only fallback) hoặc chuyển sang gọi HTTP `CatalogPricingClient` và ghi vào Nợ kỹ thuật ở Ch.11. | High |
| **CRIT-03** | **CRITICAL** | §7.1 (tr.84), §7.4 (tr.92) | `P#414`, `P#416`, `P#452` | Báo cáo khai báo 4 VPS Azure dùng CPU **ARM64 (Ampere Altra)** `Standard_B2pts_v2`, nhưng workflow build image **`linux/amd64`** và script deploy kiểm tra bắt buộc `uname -m == 'x86_64'`. | Nếu đúng là VM ARM64 thì image `amd64` không thể khởi chạy chuẩn và bị `host.py` từ chối; nếu VM thực là x86_64 thì thông số phần cứng báo cáo bị sai. | `.github/workflows/backend-production.yml:117,128`; `backend/deploy/production/orchestrate.py:278`; `backend/deploy/production/host.py:796-797`. | Xác minh SKU VM thực tế trên Azure Portal (ví dụ `B2s_v2` / `B2ats_v2` hay `B2pts_v2` với multi-arch/QEMU) và đồng bộ 100% giữa báo cáo với workflow/script. | High |
| **CRIT-04** | **CRITICAL** | §2.1, §4.3.2, §5.5.1 vs §5.5.4 (tr.56), Hình 5-x (`image8.jpg`) | `TBL#168` dòng 6, `P#277–278` vs `TBL#321` dòng 2, `image8.jpg` | §2.1 & §5.5.1 mô tả AI Service là HTTP stateless độc lập Broker/DB; §5.5.4 & `image8.jpg` lại vẽ AI dùng `Redis (AI_REDIS_URL) + RabbitMQ` phát `kyc.reviewing/failed`. | Gây hiểu sai hoàn toàn luồng xử lý eKYC hiện hành (do `user-trust-service` worker điều phối qua HTTP sync tới AI). | `ai/app/main.py:103-121`; `ai/docker-compose.yml:5-6`; `backend/apps/user-trust-service/src/kyc/kyc-worker.service.ts:235-272`. | Sửa `TBL#321` dòng 2 và `image8.jpg` phản ánh đúng runtime HTTP stateless; chỉ ghi chú ngắn gọn các module Celery/Redis/RMQ cũ là mã legacy không còn mount. | High |
| **CRIT-05** | **CRITICAL** | Toàn tài liệu (Header/Footer/Page) | `word/header1.xml`, `Sect#1`, `Sect#2`, `Sect#3` | `header1.xml` ghi sai học phần **`PBL5: DỰ ÁN KỸ THUẬT MÁY TÍNH`**; `Sect#1` reset số trang về `1` từ §5.1; `Sect#2` và `Sect#3` (từ §5.2 tới Ch.12) mất sạch Header, Footer và số trang. | Lỗi trình bày nghiêm trọng nhất: sai tên môn học/đồ án và mất số trang ở 85+ trang cuối, làm hỏng toàn bộ Mục lục. | `word/header1.xml`; `word/document.xml` `P#17, P#234, P#236, FINAL_SECT#561`. | Đổi `header1.xml` về đúng học phần (`KIẾN TRÚC HƯỚNG DỊCH VỤ` / `PBL6`); gắn lại Header/Footer `Link to Previous` cho `Sect#2` và `Sect#3`; đánh số trang liên tục và Update TOC. | High |
| **CRIT-06** | **CRITICAL** | §6.6 (tr.76), §7.4 (tr.91), §8.3 (tr.99), §10.2 (tr.111) | `TBL#375`, `P#450`, `P#486`, `TBL#540` | (1) §8.3 khẳng định 6 service (Order..Wallet) *"hoạt động tốt trong môi trường triển khai"*, mâu thuẫn trực tiếp với §6.6 & §7.4 cảnh báo `services.json` mới kiểm `health-only`. (2) Bảng 10.1 (`QS-2`) trình bày ước tính `85–180 ms` như kết quả *"đo SSE cục bộ"* và ghi các tổ hợp test (`71/71`, `104/104`, `50/50`) không có chứng từ trong repo. | Thổi phồng mức độ kiểm chứng thực tế trên Production và ngộ nhận số liệu ước tính thành kết quả thực nghiệm. | `backend/deploy/production/services.json:78-161`; `host.py:933,1054`; `orchestrate.py:293`; `backend/docs/reports/bidding-sse-phase3-remediation.md:279-287`. | Viết lại `P#486` nhất quán với trạng thái `health-only` ở §6.6 & §7.4; tách bạch số đo thực nghiệm và số ước tính ở Bảng 10.1; đính kèm hoặc dẫn nguồn log test cho mọi con số. | High |

### Nhóm MAJOR (12 phát hiện)

| ID | Mức độ | Chương / Mục | Trích dẫn / Hình / Bảng gốc | Mô tả vấn đề | Tác động | Bằng chứng mã nguồn / XML | Đề xuất sửa | Độ tin cậy |
| :--- | :---: | :--- | :--- | :--- | :--- | :--- | :--- | :---: |
| **MAJ-01** | **MAJOR** | Toàn tài liệu (Hình & Bảng) | `P#280,296,310,338,346,347,350,353,356,380,397,399,409,424,442`, `P#250,254,357,360,363,366,463` | 10 caption hình còn `x`, Hình `71` bị dính chữ `Quy trình CI/CD`, Hình 5.1 nhảy sang 5.3; Hình 6.x tại §6.4 (`P#353`) **copy nhầm tiêu đề của §6.3**; 4 hình & 12 bảng không vào Danh mục hình/bảng do sai style (`OwnerTag`) hoặc thiếu caption. | Không thể tra cứu hình/bảng; gây hiểu nhầm nội dung sơ đồ §6.4. | `word/document.xml` & `analyze_format.py` output. | Đánh lại toàn bộ số Hình/Bảng theo chương, áp dụng đúng style `pictureSub` / `TableCaption`, sửa caption `P#353` và `P#424`, cập nhật Danh mục hình/bảng. | High |
| **MAJ-02** | **MAJOR** | §2.2, §4.1, §5.2, §5.5.4, §10.1 | `TBL#172`, `TBL#205`, `TBL#239`, `image23.png` | Báo cáo nói 12 dịch vụ nhưng Bảng 2.1, 4.1, 5.2 chỉ liệt kê 11 dịch vụ (bỏ sót `api-gateway` khỏi bảng); đồng thời không đề cập CLI app thứ 13 trong `backend/apps/` là **`tracking-replay`**. | Sai lệch kiểm kê kiến trúc khi đối chiếu với thư mục `backend/apps/` và `nest-cli.json`. | `backend/nest-cli.json`; `backend/apps/tracking-replay/src/main.ts:1-46`; `backend/deploy/production/services.json`. | Bổ sung `API Gateway` vào bảng dịch vụ hoặc ghi chú rõ *"11 dịch vụ nghiệp vụ + 1 API Gateway + 1 công cụ CLI tracking-replay"*. | High |
| **MAJ-03** | **MAJOR** | §5.5.3 (tr.49) | `P#300` | Khẳng định `outbox_events` triển khai tại 10 service phát sự kiện gồm **`notification-service`**. | Đánh giá sai vai trò của `notification-service` (hiện là service thuần tiêu thụ sự kiện + đẩy FCM). | `backend/apps/notification-service/prisma/schema.prisma:154-165` (có bảng) nhưng `grep` trong `notification-service/src` không có publisher. | Sửa `P#300`: nêu rõ 9 service đang vận hành Outbox publisher chủ động, còn `notification-service` mới khai báo bảng dự phòng trong schema. | High |
| **MAJ-04** | **MAJOR** | §1.2.2, §4.1, §5.5.4 | `TBL#154` (`FR-09`, `FR-24`), `TBL#205` dòng 2, `TBL#313` dòng 2 | Gán chức năng xử lý **khiếu nại** (`complaints`) cho `User & Trust Service`. | Sai service sở hữu nghiệp vụ thực tế đang chạy trong code. | `user-trust-service/prisma/schema.prisma:283-316` (chỉ có model, 0 controller/service); `order-service/src/orders/orders.service.ts:1163-1747` (cài đặt đầy đủ cửa sổ 7 ngày & phân xử). | Cập nhật Bảng 4.1 và §5.5.4: nêu rõ `complaints` ở `user-trust-service` mới ở mức schema dự trữ, còn xử lý tranh chấp/khiếu nại đơn hàng thuộc `Order Service`. | High |
| **MAJ-05** | **MAJOR** | §2.1, §5.1, §6.1, §6.3 | `TBL#168` dòng 5, `image6.jpg`, `image11.png`, `image14.png` | Mô tả Web Frontend (Next.js) phục vụ *"đồng thời cổng người dùng và trang quản trị"*, dẫn đến `image11.png`/`image14.png` vẽ Web Client đăng ký/đăng nhập như người dùng cuối. | Thổi phồng phạm vi thực tế của Frontend. | `frontend/src/app/(end-users)/` (chỉ có `/services` và `/services/[id]` hoàn chỉnh; `/`, `/workers`, `/map`, `/download-app` là stub `<h1>`). | Thu hẹp mô tả trong Bảng 2.1 và Ch.6: Web Frontend tập trung vào Admin Dashboard + trang công khai tra cứu dịch vụ/giới thiệu ứng dụng. | High |
| **MAJ-06** | **MAJOR** | §5.4, §6.4, §6.5, §6.6 | `TBL#255` dòng 26, `TBL#364`, `image15.png`, `image16.png`, `image17.jpg` | Các hợp đồng sự kiện không khớp code: (1) `acceptProposal` không phát `booking_proposal.finalized`; (2) `withdraw` không phát event; (3) Scheduler phát `service_request.bidding_closed` (không phải `bidding_closed`); (4) `service_request.published` mới kích hoạt Matching/Bidding (không phải `created`); (5) `Payment(pending)` tạo ở `order.created`, mở ở `order.completed`. | Sai hợp đồng tích hợp bất đồng bộ (Event Contracts) khi đối chiếu code. | `orders.service.ts:346`; `order-deadline-scheduler.service.ts:115`; `service-requests.service.ts:868`; `payment-service/src/order-events/order-events.service.ts:68-103`. | Sửa đồng bộ bảng trạng thái, bảng §5.4 và các sơ đồ `image15`, `image16`, `image17` theo đúng tên sự kiện trong source code. | High |
| **MAJ-07** | **MAJOR** | §5.1, §5.3, §7.1, §7.2, §7.3 | `image5.png`, `image6.jpg`, `image7.png`, `image8.jpg`, `image20.jpg`, `image21.jpg`, `image22.jpg` | Lỗi đồ họa & kiến trúc trên các sơ đồ lớn: dính khung chọn `x` draw.io (`image5`, `image7`); đường vẽ cắt xuyên `Payment DB`/`Catalog`/`Order` (`image6`); vẽ nhầm `Matching -> Redis` thay vì `Catalog/Tracking -> Redis` (`image6`); thiếu kết nối WireGuard ngang hàng giữa VPS2/3/4 về VPS1 (`image20`); thiếu `soak 20s` trong pipeline (`image22`). | Làm người chấm hiểu sai kiến trúc kết nối và giảm chất lượng thẩm mỹ tài liệu. | `catalog-service.module.ts:24`; `tracking-service.module.ts:18`; `services.json`; `orchestrate.py:365`. | Xuất lại ảnh sạch và chỉnh sửa lại dây nối trên từng sơ đồ theo mục 6 của báo cáo kiểm định này. | High |
| **MAJ-08** | **MAJOR** | §5.5, §7, §8.3, §10 | `image8.jpg` (`9.11 in`), `image9.jpg` (`8.46 in`), `image17.jpg` (`6.68 in`), `image20.jpg` (`6.39 in`), `TBL#319,321,418,421,498` | 4 ảnh và 5 bảng vượt quá kích thước vùng in ngang A4 dọc (`6.26 in` / `9009 dxa`). `TBL#361` có `gridCols` 13 cột hỏng cấu trúc. `TBL#373/375` bị chẻ đôi qua trang. | Khi xuất PDF hoặc in, bảng và sơ đồ sẽ bị cắt mất phần bên phải hoặc bị bóp méo. | `word/document.xml` `<wp:extent>` và `<w:tblGrid>`. | Thu chiều rộng ảnh về `≤ 6.26 in` (hoặc đặt trang ngang cho `image8.jpg`/`image9.jpg`); đặt `tblW` cố định `≤ 9000 dxa` cho tất cả các bảng; lặp dòng header cho bảng chẻ trang. | High |
| **MAJ-09** | **MAJOR** | §1.2.2 (tr.8) | `TBL#154` dòng 11–12 | `FR-11` và `FR-12` có văn bản **trùng lặp hoàn toàn**: cùng là *"Quản lý chuyên môn, dịch vụ và khu vực hoạt động"*. | Bỏ sót yêu cầu chức năng *"Tiếp nhận yêu cầu dịch vụ và gửi báo giá"* của Thợ khỏi bảng Yêu cầu cốt lõi. | `document_dump.txt` lines 393–400. | Sửa `FR-12` thành *"Tiếp nhận yêu cầu dịch vụ phù hợp và gửi/chỉnh sửa báo giá"*. | High |
| **MAJ-10** | **MAJOR** | §4, §5.5, §7, §8, §9 | Nhiều đoạn lặp | Nội dung về Database-per-Service, Outbox/Idempotency, phân bổ 4 VPS/WireGuard và VNPay Sandbox bị lặp lại 4–6 lần xuyên suốt các chương; ngược lại §6.2, §6.4, §6.5 hoàn toàn không có đoạn văn dẫn nhập và phân tích. | Cấu trúc dàn trải, thiếu cân đối giữa phần mô tả và phần phân tích chuyên sâu. | Toàn văn `document_dump.txt`. | Cắt giảm trùng lặp bằng cách tóm tắt ở Chương 4 và tham chiếu chéo sang §5.5 / Chương 7; viết thêm đoạn dẫn & phân tích cho §6.2, §6.4, §6.5. | Medium |
| **MAJ-11** | **MAJOR** | §6.5, §6.7 | `image16.png` bước 8–9, `image18.png`, `image19.png` | Trong `image16.png`, bước 9 xuất hiện trước bước 8 và Gateway gọi nhầm sang Bidding; trong `image18.png`, gộp `Auth/Bidding/Order` làm mờ luồng JWT+`Auth` khi connect Socket; trong `image19.png`, gộp nhầm `message.read` vào trong nhánh `alt` gửi tin nhắn. | Gây hiểu lầm trình tự thực thi của các giao thức trọng tâm (Bidding & Chat). | `booking-proposals.service.ts:150`; `message-service/src/identity.ts:12-33`; `realtime.ts:163-228`. | Vẽ lại các bước bị đảo/gộp trên 3 sequence diagram theo đúng thứ tự code. | High |
| **MAJ-12** | **MAJOR** | §1.1–1.2, §5.2, §7.1 | Chương 1, Chương 5.2, Chương 7 | Thiếu phân tích tiêu chí tách ranh giới dịch vụ (Bounded Context) và thiếu đánh giá điểm nghẽn / rủi ro đơn điểm lỗi (SPOF) khi toàn bộ edge + Auth + User-Trust dồn vào VPS1 1 GiB RAM. | Báo cáo thiên về liệt kê kiến trúc có sẵn thay vì chứng minh tính hợp lý của thiết kế ở bậc đại học. | `compose.production.yml:30-99` (VPS1 gánh 5 container = 704 MiB). | Bổ sung đoạn phân tích Bounded Context ở §4.1/§5.2 và phân tích điểm nghẽn VPS1 ở §7.1/Ch.11. | Medium |

### Nhóm MINOR (10 phát hiện)

| ID | Mức độ | Chương / Mục | Trích dẫn gốc | Mô tả vấn đề | Tác động | Bằng chứng | Đề xuất sửa | Độ tin cậy |
| :--- | :---: | :--- | :--- | :--- | :--- | :--- | :--- | :---: |
| **MIN-01** | **MINOR** | §8.2 (tr.95) | `TBL#464` dòng 3 (`phát keepalive mỗi 15s`) | Viết gộp SSE keepalive mỗi 15s cho cả Bidding và Tracking. | Thiếu chính xác ở tầng chi tiết kỹ thuật. | `bidding-service/src/sse/sse.service.ts:25` (`15000ms`); `tracking-service/src/common/stream/timeline-stream.service.ts:451,459` (sync DB `5s`, heartbeat **`25s`**). | Phân tách rõ: Bidding giữ kết nối 15s, Tracking phát ping mỗi 25s + đồng bộ DB 5s. | High |
| **MIN-02** | **MINOR** | §5.3 (tr.32–33) | `TBL#251` dòng 7, `image7.png` | Ghi tên schema của Auth Service là `auth` thay vì `auth_service`. | Không nhất quán với §5.5.1, §5.5.4 và §8.3. | `auth-service/prisma/schema.prisma`, `libs/database/src/auth.prisma.service.ts`. | Đổi `schema: auth` → `schema: auth_service`. | High |
| **MIN-03** | **MINOR** | §6.1 (tr.58), §10.2 (tr.111) | `P#343`, `TBL#540` (`khóa lần 5 (429)`) | Ở lần nhập sai mật khẩu thứ 5, `login()` ghi nhận khóa rồi vẫn trả `422`; lần thứ 6 trở đi trong 15 phút mới trả `429`. | Diễn đạt dễ gây hiểu nhầm mã HTTP trả về ngay tại request thứ 5. | `auth-service/src/login/login-flow.service.ts:58,98-103`. | Diễn đạt lại: *"khóa tài khoản sau 5 lần sai; từ lần thử tiếp theo trả về 429"*. | High |
| **MIN-04** | **MINOR** | §6.3 (tr.61) | `image14.png` | Chỉ hiển thị cache Redis `300s` cho `/services`, bỏ sót `/categories` (`300s`) và detail `/:id` (`3600s`). | Mô tả chưa đầy đủ cơ chế cache của Catalog Service. | `catalog-service/src/categories/categories.service.ts:181,226`; `services.service.ts:221,254`. | Ghi chú bổ sung TTL `300s` (danh sách) và `3600s` (chi tiết). | High |
| **MIN-05** | **MINOR** | Toàn tài liệu | `c mnnnnnnnnhỉ`, `hông báo`, `RET Proxy`, `teho`, `kiến của`, `sỡ hữu`, `),` | Tồn tại nhiều lỗi chính tả, đánh máy và lỗi ngắt dấu ngoặc (`P#433–434`). | Giảm sự chỉn chu của văn bản học thuật. | `P#148,166,257,433-434,544`, `TBL#239,255,498,557`. | Rà soát và sửa toàn bộ các lỗi đánh máy nêu ở Mục 3.3. | High |
| **MIN-06** | **MINOR** | Toàn tài liệu | `HandyGo`/`HANDYGO`/`HANDY GO`, `đăng ký`/`đăng kí`, `kỹ thuật`/`kĩ thuật` | Không nhất quán tên thương hiệu, quy tắc chính tả `i/y` và cách gọi `Thợ` vs `người làm` vs `worker`. | Thiếu chuẩn hóa thuật ngữ dù có Chương 12 (*Thuật ngữ*). | Toàn văn `document_dump.txt`. | Chuẩn hóa 1 dạng duy nhất (`HandyGo`, `đăng ký`, `kỹ thuật`, `kỳ vọng`, `Thợ`). | High |
| **MIN-07** | **MINOR** | Toàn tài liệu | `Heading1` chữ thường/hoa lẫn lộn, `DANH MỤC HÌNH ảnh` | Định dạng viết hoa của tiêu đề cấp 1 và danh mục không đồng bộ; 242 câu có trung bình 27,4 từ/câu, 25 câu ≥ 45 từ (tối đa 96 từ ở `P#458`). | Mất đồng bộ thị giác trên Mục lục và nặng nề khi đọc. | `word/document.xml`, `check_prose.py`. | Viết HOA toàn bộ `Heading1` và `DANH MỤC HÌNH ẢNH`; tách các câu >40 từ thành 2–3 câu ngắn. | High |
| **MIN-08** | **MINOR** | Toàn tài liệu | Font & size trộn lẫn (`sz=19,24,26,28,30`, `Calibri`, `Times New Roman`, `Wingdings`) | Thân bài bị trộn cỡ chữ 9.5pt (`P#408`), 12pt và 13pt, dùng font `Calibri`/`Wingdings` rải rác trong một số đoạn trống/chú thích. | Bố cục chữ không đều giữa các trang/chương. | `analyze_format.py` output. | Chuẩn hóa toàn bộ thân bài về `Times New Roman`, 13 pt (hoặc 12 pt thống nhất), line spacing `1.5`. | High |
| **MIN-09** | **MINOR** | Trang bìa & §6.6 | `ĐÀ NẴNG, 12/2026` vs `08/11/2026` | Bìa ghi tháng 12/2026 (thời điểm hiện tại là 30/11/2026); cần bảo đảm đồng bộ với ngày nộp/bảo vệ chính thức. | Nguy cơ sai lệch mốc thời gian nếu nộp trong tháng 11/2026. | `P#17` (`ĐÀ NẴNG, 12/2026`), `TBL#375` (`08/11/2026`). | Xác nhận lại tháng nộp chính thức (11/2026 hay 12/2026). | Medium |
| **MIN-10** | **MINOR** | §1.2.1 (tr.7) & §3.1 (tr.18) | `P#145–149`, `TBL#189` | `P#145` nói *"ba nhóm chức năng chính"* nhưng liệt kê **4** gạch đầu dòng (`Khách hàng`, `Thợ`, `Quản trị viên`, `End user`); `TBL#189` bỏ trống STT dòng 2–7. | Mâu thuẫn số đếm ngay trong một đoạn ngắn và lỗi bảng. | `document_dump.txt` lines 331–339, 665–691. | Sửa `P#145` khớp số lượng (hoặc gộp `End user` thành Khách vãng lai), điền đủ STT `1..7` trong Bảng 3.1. | High |

### Nhóm OBSERVATION (5 ghi nhận)

| ID | Mức độ | Chương / Mục | Tham chiếu | Ghi nhận & Khuyến nghị cải thiện | Độ tin cậy |
| :--- | :---: | :--- | :--- | :--- | :---: |
| **OBS-01** | **OBSERVATION** | §5.5.4 (tr.52–56) | `TBL#313..321` | Bảng Source of Truth liệt kê 8/11 bảng ở `auth`, 9/17 ở `user-trust`, 7/10 ở `order`, 5/6 ở `matching`, 11/16 ở `payment`, 8/9 ở `wallet`. Nên bổ sung chữ *"Các bảng chính"* trong tiêu đề cột hoặc liệt kê đủ các bảng phụ trợ (`rate_limits`, `dead_letter_events`, `failed_inbound_events`, `inbound_event_reconciliations`) để khớp tuyệt đối với con số 94 bảng ở §8.3. | High |
| **OBS-02** | **OBSERVATION** | §5.5.4 & `docs/dbml` | `docs/dbml/*.dbml` | Thư mục `docs/dbml/` có 14 file DBML nhưng nhiều file đã cũ hơn Prisma schema (ví dụ không có `message-service`, `catalog-service-v1.dbml` ghi `service_categories` thay vì `categories`, `wallet-service-v2.dbml` ghi `consumed_events` thay vì `inbox_events`). Báo cáo nên nêu rõ **Prisma schema là nguồn chuẩn**, tránh trích dẫn chéo DBML cũ làm nguồn xác thực ngang hàng. | High |
| **OBS-03** | **OBSERVATION** | §2.3.1, §7.2 | `PricingEstimatorService:75-77`, `ai/matching/core/config.py:53-56` | Mặc dù báo cáo khẳng định không lưu khóa cứng bí mật trong mã nguồn (`P#180`), `PricingEstimatorService` và `ai/matching` vẫn có chuỗi fallback mặc định `'handy-go-internal-service-secret-key-12345'` khi thiếu biến môi trường. Đáng đưa vào mục *Nợ kỹ thuật / Rủi ro bảo mật* ở Chương 11. | High |
| **OBS-04** | **OBSERVATION** | §7.4, §6.6 | `backend/deploy/production/services.json` | 6 service (Order, Bidding, Matching, Tracking, Payment, Wallet) hiện đã có đầy đủ controller, migration và test nhưng vẫn giữ `"scope": "health-only"` trong `services.json`. Nên giải thích rõ đây là cấu hình giới hạn phạm vi smoke check khi deploy, đồng thời cập nhật `README.md` triển khai (vẫn ghi cũ 112 MiB cho Payment/Wallet thay vì 192 MiB thực tế). | High |
| **OBS-05** | **OBSERVATION** | §5.5.1 / Chương 10 | `Catalog` & `Order` (`TBL#373` vs `services.json`) | Với các bằng chứng hiệu năng (`p50 = 85,7 ms`, `266/268 test Python`), nên bổ sung chú thích ngắn về **commit hash / ngày đo / điều kiện môi trường** để đạt chuẩn tái lập (reproducibility) của báo cáo khoa học đại học. | High |

---

## 9. KẾ HOẠCH ƯU TIÊN SỬA CHỮA (RECOMMENDED CORRECTION PRIORITIES)

### Giai đoạn P0 — Bắt buộc hoàn thành trước khi nộp (Critical Blockers)
1. **Điền đủ nội dung còn thiếu:** Hoàn thiện **Bảng phân công nhiệm vụ** (`TBL#19`), viết đầy đủ **Chương 11** (*Risk Register* gồm các rủi ro thực tế như RAM 1 GiB VPS1, SPOF tại VPS1, xung đột `amd64` vs `ARM64`, giới hạn free-tier Supabase/CloudAMQP/Upstash, `health-only` probe; và bảng *Technical Debt* gồm cross-schema query `catalog_service.services`, fallback secret mặc định, stub routes trên Web Admin, `complaints` schema chưa có API, `notification` Outbox chưa nối publisher), và bổ sung **Tài liệu tham khảo**.
2. **Dọn sạch bản nháp:** Xóa toàn bộ 8 đoạn `Guide`, 14 đoạn `OwnerTag`, `P#335`, và 3 ghi chú rà soát nội bộ (`P#333`, `P#392`, `P#416`).
3. **Sửa hệ thống Header, Footer và Số trang:** Đổi `PBL5: DỰ ÁN KỸ THUẬT MÁY TÍNH` trong `header1.xml`; sửa `Sect#1`–`Sect#3` để trang bìa không đánh số, phần đầu đánh số La Mã (tùy chuẩn khoa) hoặc bắt đầu trang `1` từ Chương 1 và hiển thị liên tục đến trang cuối (kể cả trang ngang Hình 5.1).

### Giai đoạn P1 — Sửa mâu thuẫn kỹ thuật & Sơ đồ cốt lõi (Major Technical Fixes)
1. **Giải trình trung thực ngoại lệ kiến trúc:**
   - Thừa nhận trong §5.5 việc `order-service` đọc `catalog_service.services` qua SQL và cập nhật `image8.jpg` tương ứng.
   - Xác nhận lại CPU của 4 VPS Azure (sửa lại là `x86_64` hoặc giải trình cách chạy `linux/amd64` trên `ARM64`), kiểm tra lại lý do `host.py` khóa `x86_64`.
   - Sửa §5.5.4 và `image8.jpg` về AI Service thành HTTP stateless (bỏ Redis/RabbitMQ active ở runtime).
   - Đồng bộ §8.3 (`P#486`) với §6.6 và §7.4 về trạng thái `health-only` trong `services.json`.
   - Cập nhật Bảng 10.1 (`QS-2`, `QS-5`) về tính chất ước tính của `85–180 ms`, hành vi `422 → 429` của đăng nhập sai lần 5→6, và rà soát lại các số test `71/71`, `104/104`, `50/50`.
2. **Sửa toàn bộ sơ đồ có lỗi:**
   - Xuất lại `image5.png` và `image7.png` (bỏ dấu `x` selection của draw.io).
   - Sửa `image6.jpg` (bỏ dây cắt ngang `Payment DB`, nối `Redis` vào `Catalog`/`Tracking`, thêm `VNPay`).
   - Sửa `image15.png` (sửa caption copy nhầm và thứ tự gọi Pricing), `image16.png` (sửa bước 8–9 và xóa `booking_proposal.finalized`), `image17.jpg` (`order.completed` vs `order.created`), `image18.png` / `image19.png` (tách `Auth` khỏi `Bidding/Order`, tách nhánh `message.read`), `image20.jpg` (thêm liên kết ngang hàng WireGuard), `image22.jpg` (thêm `soak 20s`).
3. **Đánh số lại toàn bộ Hình và Bảng:** Xóa mọi placeholder `x`, sửa `Hình 71` & `Hình 5.3`, chuyển toàn bộ caption về đúng style `pictureSub`/`TableCaption`, sau đó **Update Entire Table** cho Mục lục, Danh mục hình và Danh mục bảng.

### Giai đoạn P2 — Chuẩn hóa học thuật & Định dạng (Polish & Consistency)
1. Thu gọn `image8.jpg`, `image9.jpg`, `image17.jpg`, `image20.jpg` về `≤ 6.26 in` (hoặc đặt trang ngang cho `image8.jpg` và `image9.jpg`); chỉnh độ rộng 5 bảng tràn lề (`TBL#319, 321, 418, 421, 498`) về `≤ 9000 dxa`; gộp hoặc thêm dòng tiêu đề lặp lại cho `TBL#373/375`.
2. Viết đoạn dẫn nhập & kết luận cho các mục đang trống chữ trong Chương 6 (§6.2, §6.4, §6.5) và sửa trùng lặp `FR-11`/`FR-12`, sửa danh sách 11 vs 12 dịch vụ (`API Gateway`, `tracking-replay`), giảm bớt lặp lại giữa §4.2, §5.5, §7, §8, §9.
3. Sửa toàn bộ lỗi chính tả, ngắt dấu ngoặc, font/cỡ chữ (`Times New Roman` 13pt đồng nhất), viết HOA đồng bộ `Heading1`, tách các câu quá dài >45 từ, thống nhất `HandyGo` / `đăng ký` / `kỹ thuật` / `Thợ`.

---

## 10. CÁC HẠNG MỤC CẦN CON NGƯỜI XÁC NHẬN (ITEMS REQUIRING HUMAN CONFIRMATION)

1. **Cấu hình phần cứng thực tế của 4 VPS Azure:** Hiện tại các VM đang chạy SKU `Standard_B2pts_v2` (ARM64) với QEMU emulation hay thực tế là SKU `x86_64` (như `Standard_B2s_v2` / `B2ats_v2`)? (Vì `host.py:796` đang yêu cầu `uname -m == 'x86_64'`).
2. **Phạm vi vận hành thực tế của 6 dịch vụ `health-only`:** Trên 4 VPS Production hiện tại, đã kích hoạt đầy đủ các luồng nghiệp vụ `Order`, `Bidding`, `Matching`, `Tracking`, `Payment`, `Wallet` cho kiểm thử thực tế chưa, hay mới chỉ dựng container chạy kiểm tra `/health` như `services.json` ghi nhận?
3. **Nguồn số liệu `5.153` dòng trong Bảng §8.3 và bộ test `71/71`, `104/104`, `36 unit`, `50/50` ở Bảng 10.1:** Nhóm cần cung cấp log chạy lệnh hoặc tệp bằng chứng tương ứng (kèm ngày chạy và commit) nếu muốn giữ các con số này trong bản nộp chính thức.
4. **Thống nhất ngày tháng & tên học phần chính thức:** Trang bìa đang ghi `ĐÀ NẴNG, 12/2026` trong khi tài liệu ghi quyết định ngày `08/11/2026` và header đang ghi `PBL5` (trong khi Hình 10.1 ghi `PBL6`). Cần xác nhận tên môn học đúng (`Kiến trúc hướng dịch vụ` hay `PBL6`) và tháng nộp báo cáo.
5. **Quyết định xử lý với truy vấn chéo `catalog_service.services` của `order-service`:** Nhóm có dự kiến giữ nguyên để làm *Nợ kỹ thuật có kiểm soát* (và sửa báo cáo thừa nhận điều đó) hay sẽ chuyển sang gọi `CatalogPricingClient` trước khi bảo vệ?
6. **Phân công nhiệm vụ thực tế của 5 thành viên:** Cần các thành viên tự điền chính xác phần việc trong `Bảng phân công nhiệm vụ` (`TBL#19`).

---

*Xác nhận nguyên tắc chỉ đọc (Read-Only): Báo cáo kiểm định này chỉ tạo tệp mới [`docs/agy-KTHDV-AUDIT-REPORT.md`](file:///Users/apple/QUOCDUY/PBL6/docs/agy-KTHDV-AUDIT-REPORT.md); tệp [`docs/KTHDV.docx`](file:///Users/apple/QUOCDUY/PBL6/docs/KTHDV.docx) và toàn bộ mã nguồn dự án hoàn toàn không bị chỉnh sửa.*
