# Rà soát báo cáo KTHDV — HandyGo

**Tài liệu đối chiếu** [KTHDV.docx](KTHDV.docx) · **Mốc mã nguồn** `ed2b7c7eb9bfca628dbf3e6b347ac57a50761682`

**Chưa nên nộp.** Sửa trước bốn lỗi về [truy vấn dữ liệu](#c03--order-đọc-trực-tiếp-dữ-liệu-catalog), [thời điểm tạo thanh toán](#c04--sơ-đồ-tạo-bản-ghi-thanh-toán-sai-thời-điểm), [kiến trúc máy chủ](#c02--kiến-trúc-vps-không-khớp-pipeline) và [trạng thái triển khai](#c01--khẳng-định-sáu-dịch-vụ-đã-hoạt-động-tốt). Sau đó hoàn thiện [Chương 11](#m03--chương-11-vẫn-là-dàn-ý), [tài liệu tham khảo](#m04--mục-tài-liệu-tham-khảo-trống) và đối soát [Bảng 10.1](#m21--bảng-101-gộp-số-đo-ước-tính-và-kết-quả-chưa-có-nguồn).

**Cách tìm lỗi trong Word.** Số “tr.” dưới đây lấy từ cách đánh số của Microsoft Word khi mở bản sao chỉ đọc của DOCX. Khi đếm từ bìa, số trang vật lý cao hơn một đơn vị. Ví dụ, **tr. 76** là **trang 77 tính từ bìa**. Bản Word hiện có mục lục lưu số cũ. Mỗi mục có một câu, tên hình hoặc dòng bảng làm từ khóa tìm kiếm. Sửa các mục đánh dấu **C** trước. **M** là lỗi quan trọng, **N** là lỗi nhỏ, **O** là đề xuất. Có 42 mục, gồm 4 C, 23 M, 12 N và 3 O.

## Phần đầu báo cáo

### N08 — Đầu trang còn tên học phần cũ

- **Vị trí** · **Bìa, trang đầu tệp** · Phần Header. Tìm «PBL5: DỰ ÁN KỸ THUẬT MÁY TÍNH».
- **Vấn đề** · Header của section bìa còn tên PBL5. Footer thân bài dùng trường số trang và có section ngang ở Hình 5.1, nên cần kiểm tra việc nối số qua section này.
- **Cách sửa** · Mở Header ở bìa và bỏ dòng PBL5 theo mẫu học phần. Sau Hình 5.1, kiểm tra `Link to Previous` và `Continue from previous section` nếu quy định yêu cầu đánh số liên tục.

### M01 — Bảng phân công thiếu nhiệm vụ

- **Vị trí** · **tr. 1** · «BẢNG PHÂN CÔNG NHIỆM VỤ», cột «Các nhiệm vụ» và «Đánh giá».
- **Vấn đề** · Cột nhiệm vụ trống hoặc chỉ có dấu chấm. Cả năm dòng đang ghi «Đã hoàn thành».
- **Cách sửa** · Điền nhiệm vụ theo [bảng phân công đã đối chiếu](KTHDV-PHAN-CONG.md). Xác nhận người viết mục 5.3 và 7.4 với nhóm. Điền cột đánh giá sau khi người phụ trách kiểm tra kết quả.

### M23 — Mục lục và danh mục hình, bảng đã lệch

- **Vị trí** · **tr. 2, 5 và 6** · «MỤC LỤC», «DANH MỤC HÌNH ảnh» và «DANH MỤC BẢNG». Các caption dễ nhận ra là «Hình 5-x», «Hình 6.x» và «Hình 71».
- **Vấn đề** · Danh mục hình lưu 17 mục trong khi thân bài có 21 hình nội dung. Cả hai hình mục 6.2, hình mục 6.4 và hình vòng báo giá mục 6.5 đang bị thiếu trong danh mục. Nhiều bảng có caption nhập tay. Caption ở mục 7.2 dính chữ «Quy trình CI/CD».
- **Cách sửa** · Dùng **Insert Caption** cho từng hình và bảng, đánh số theo chương. Đặt caption mục 6.4 là «Sơ đồ tuần tự tạo yêu cầu dịch vụ và ghép thợ». Bỏ chữ «Quy trình CI/CD» khỏi caption hình mạng ở 7.2. Sau khi sửa nội dung, cập nhật toàn bộ trường và kiểm tra lại danh mục.

## Chương 1–4 — Mục tiêu, ràng buộc và ngữ cảnh

### N01 — Hai đoạn đầu lặp mục đích đề tài

- **Vị trí** · **tr. 7** · Mục 1.1.1–1.1.2. Tìm «ngày càng phổ biến» và «được xây dựng nhằm tạo ra một nền tảng».
- **Vấn đề** · Phần tổng quan và mục tiêu cùng diễn giải việc kết nối khách hàng với thợ. Câu về xu hướng thị trường chưa có nguồn.
- **Cách sửa** · Dùng 1.1.1 để nêu bài toán, khó khăn và đối tượng. Dùng 1.1.2 để nêu mục tiêu thiết kế và tiêu chí đánh giá. Dẫn nguồn cho nhận định về xu hướng hoặc bỏ cụm «ngày càng phổ biến».

### N02 — Tác nhân công khai dùng nhiều tên

- **Vị trí** · **tr. 7–8**, đối chiếu **tr. 19 và 94** · Mục 1.2.1, đoạn «ba nhóm chức năng chính» và dòng «End user». Đối chiếu Hình 3.1 ở mục 3.2 và Bảng 8.1.
- **Vấn đề** · Đoạn mở nói ba nhóm rồi liệt kê thêm End user. Bảng 8.1 gọi đối tượng này là khách chưa đăng nhập.
- **Cách sửa** · Giữ ba vai trò nghiệp vụ là khách hàng, thợ và quản trị viên. Trong đoạn riêng và sơ đồ ngữ cảnh, dùng «khách chưa đăng nhập» cho tác nhân có quyền tra cứu công khai. [Tuyến Catalog công khai](../backend/apps/catalog-service/src/services/services.controller.ts#L71)

### M02 — FR-11 và FR-12 trùng nội dung

- **Vị trí** · **tr. 9** · Mục 1.2.2, Bảng 1.1, hai dòng **FR-11** và **FR-12**. Liên quan mục 1.1.2 và Bảng 10.1.
- **Vấn đề** · Cả hai cùng ghi «Quản lý chuyên môn, dịch vụ và khu vực hoạt động». Mục tiêu kiến trúc cũng chưa được gắn với yêu cầu và kết quả kiểm chứng.
- **Cách sửa** · Giữ một dòng cho quản lý chuyên môn. Nếu nhóm xác nhận yêu cầu báo giá đang thiếu, dùng dòng còn lại cho «Tiếp nhận yêu cầu phù hợp và gửi báo giá». Sau đó liên kết các mục tiêu chính với FR, ADR hoặc QS tương ứng.

### M06 — Vẽ sai đường truy cập chat

- **Vị trí** · **tr. 13** (Bảng 2.1) và **tr. 25** (Hình 5.1) · Mục 2.1, Bảng 2.1, dòng «Ứng dụng di động» có câu «Mọi yêu cầu đi qua API Gateway». Mục 5.1, Hình 5.1, đường từ Nginx đi qua khối Payment DB về phía Message.
- **Vấn đề** · Hình và câu mô tả đưa chat qua sai thành phần. Cấu hình production chuyển REST hội thoại và Socket.IO thẳng từ Nginx đến Message Service.
- **Cách sửa** · Vẽ hai nhánh từ Nginx. Nhánh API nghiệp vụ thông thường đi đến Gateway. Nhánh `/api/v1/conversations` và `/api/v1/chat/socket.io/` đi đến Message Service. Bỏ cạnh Nginx → Payment DB. Chú thích riêng phần tải media trực tiếp có chữ ký. [Cấu hình Nginx](../backend/deploy/production/nginx/handygo.conf#L97)

### M19 — Phạm vi bảo mật được mô tả quá rộng

- **Vị trí** · **tr. 13, 15 và 89** · Mục 2.1, dòng «Chỉ mở cổng HTTPS công khai». Mục 2.3.1, đoạn «đều sử dụng kênh mã hóa TLS» và «loại bỏ toàn bộ header nội bộ». Đối chiếu mục 7.2, «Cấu hình và bảo mật môi trường».
- **Vấn đề** · Compose công bố cổng 80 cho chuyển hướng HTTP và ACME. Quy tắc lọc header áp dụng theo tuyến. Mức TLS tới hạ tầng cloud cần bằng chứng môi trường. PricingEstimator còn có giá trị cấu hình dự phòng trong mã.
- **Cách sửa** · Ghi rõ vai trò của 80/443, phạm vi lọc header và đường WireGuard. Mô tả TLS cloud là yêu cầu triển khai nếu chưa có kết quả xác minh. Giới hạn khẳng định về secret theo cơ chế được mã và cấu hình chứng minh. [Compose](../backend/deploy/production/compose.production.yml#L30) · [Nginx](../backend/deploy/production/nginx/handygo.conf#L27) · [PricingEstimator](../backend/apps/order-service/src/service-requests/services/pricing-estimator.service.ts#L62)

### M15 — Lẫn VNPay, thanh toán đơn và chế độ mô phỏng

- **Vị trí** · **tr. 17** (Bảng 2.3), **tr. 18–19** (phạm vi, ngữ cảnh), **tr. 77** (nạp điểm) và **tr. 102** (mục 8.3) · Mục 2.3.2, Bảng 2.3 dòng «VNPay (Sandbox)», cụm «xác minh kết quả trả về/IPN». Đối chiếu mục 3.1, mục 6.6 «Nạp điểm» và phần cuối mục 8.3.
- **Vấn đề** · IPN xác minh chữ ký. Return chỉ hướng dẫn tra cứu. VNPay dùng cho nạp điểm, còn thanh toán đơn có hai phương thức Cash và Point. Các chương đang ghi khác nhau về adapter sandbox và chế độ mô phỏng khi demo.
- **Cách sửa** · Dùng cùng một mô tả ở các mục. Nêu **VNPay sandbox cho nạp điểm**, **Cash/Point cho đơn hàng**, **mock cho demo khi có cấu hình**. Ghi rõ Return và IPN ở hai dòng hoặc hai nhánh. Thêm VNPay Sandbox vào Hình 3.1 nếu hình bao quát luồng nạp điểm. [Controller VNPay](../backend/apps/payment-service/src/topups/topups.controller.ts#L49) · [Quyết định phạm vi demo](payment-service/PO-DECISIONS.md#L1)

### N04 — Bảng 3.1 thiếu số thứ tự

- **Vị trí** · **tr. 18** · Mục 3.1, Bảng 3.1 «Các nội dung trong phạm vi hệ thống», cột STT.
- **Vấn đề** · Chỉ dòng đầu có số 1, sáu dòng sau để trống.
- **Cách sửa** · Điền liên tục từ 1 đến 7.

### O01 — Lý do chọn kiến trúc còn chung chung

- **Vị trí** · **tr. 20–21** (Chương 4) và **tr. 105** (dòng ADR-003) · Mục 4.1–4.2 và mục 9.2, Bảng 9.2, dòng ADR-003 «phản hồi mượt mà» và «phù hợp hơn Kafka».
- **Vấn đề** · Báo cáo nêu phương án và đánh đổi, nhưng thiếu tiêu chí so sánh cụ thể cho HandyGo.
- **Cách sửa** · Gắn quyết định với nhu cầu hiện tại như phân phối sự kiện tới các dịch vụ, yêu cầu thử lại và giới hạn công vận hành. Nếu nhóm chưa so sánh bằng phép đo, trình bày đây là lý do chọn trong phạm vi đồ án.

### N03 — Lỗi chính tả và thuật ngữ dễ tìm

- **Vị trí** · **tr. 23, 26–31, 35, 43, 104 và 115–117** · Mục 4.3.1, các bảng mục 5.2 và 5.4, tiêu đề 5.5, Bảng 9.2 và Bảng 12.1–12.2.
- **Vấn đề** · Có các lỗi «chơ chế», «vong đời», «hông báo», «ưng viên», «RET Proxy», «sỡ hữu», «teho», «Sổ các», «và kiến».
- **Cách sửa** · Sửa lần lượt thành «cơ chế», «vòng đời», «thông báo», «ứng viên», «REST proxy», «sở hữu», «theo», «sổ cái», «và kiến trúc». Tìm thêm dấu phẩy kép ở đoạn quyền Admin và dòng User & Trust. Thống nhất cách viết «đăng ký», «kỹ thuật» và «HandyGo».

## Chương 5 — Cấu trúc và hợp đồng giữa các dịch vụ

### M10 — Matching lưu Top 20, giao diện hiển thị tối đa Top 5

- **Vị trí** · **tr. 27**, đối chiếu **tr. 53–57** và **tr. 63** · Mục 5.2, bảng «Tổng hợp service ownership», dòng Matching Service «lưu trữ kết quả xếp hạng top 5». Đối chiếu mục 5.5.4 và hình 6.4.
- **Vấn đề** · Báo cáo nhầm số kết quả lưu với số gợi ý trả cho khách.
- **Cách sửa** · Sửa dòng ownership thành «Lưu tối đa 20 ứng viên đã xếp hạng. Trả tối đa 5 gợi ý cho khách hàng». Thống nhất với ô Matching trong bảng nguồn dữ liệu chuẩn và giữ nhánh khử trùng Bidding ở hình 6.4. [Matching orchestrator](../backend/apps/matching-service/src/orchestrator/matching-orchestrator.service.ts#L219) · [API trả gợi ý](../backend/apps/matching-service/src/controllers/customer-matching.controller.ts#L140)

### M07 — Sơ đồ Auth ghi sai schema

- **Vị trí** · **tr. 32** (hình) và **tr. 34** (dòng schema trong bảng) · Mục 5.3, Hình 5.3 và bảng «Phân rã thành phần thực tế của Auth Service». Tìm «schema: auth» rồi xem nhãn «/otp, /reset» trên hình.
- **Vấn đề** · Schema mặc định trong mã là `auth_service`. Hai nhãn OTP và reset dễ bị đọc thành endpoint thực.
- **Cách sửa** · Đổi `auth` thành `auth_service` trong hình và bảng. Ghi rõ nhóm route `/api/v1/auth` với ví dụ `verify-email`, `resend-otp`, `verify-reset-otp` và `reset-password`. [Kết nối Auth](../backend/libs/database/src/auth.prisma.service.ts#L10) · [OTP controller](../backend/apps/auth-service/src/otp/otp.controller.ts#L40)

### M08 — Đảo bên phát và bên nhận sự kiện

- **Vị trí** · **tr. 34** (đầu bảng) và **tr. 42** (dòng consumer) · Mục 5.4, bảng hợp đồng. Tìm «Order Service – consumer order.created» và dòng `service_request.created`.
- **Vấn đề** · Dòng thứ nhất đảo hướng event. Bảng thiếu event công bố yêu cầu, nên có thể hiểu nhầm rằng tạo nháp đã mở Matching và Bidding.
- **Cách sửa** · Ghi **Order phát `order.created` → Bidding nhận**. Thêm dòng **Order phát `service_request.published` → Matching, Bidding và Tracking nhận**. Ghi riêng `service_request.created` ở bước tạo nháp. [Consumer Bidding](../backend/apps/bidding-service/src/events/bidding-events.consumer.ts#L33) · [Order công bố yêu cầu](../backend/apps/order-service/src/service-requests/service-requests.service.ts#L850)

### M09 — Bảng hợp đồng gán route quản trị quá rộng

- **Vị trí** · **tr. 35** (dòng proxy) và **tr. 63** (hình ứng viên) · Mục 5.4, dòng Gateway → User & Trust chứa `/api/v1/admin/*`. Đối chiếu hình tổng hợp ứng viên ở mục 6.4.
- **Vấn đề** · Một số route admin thuộc Order. Route candidates được Gateway tổng hợp. Bảng còn thiếu hai tuyến chat qua Nginx.
- **Cách sửa** · Ghi cụ thể các nhánh Admin Users/KYC/Worker Registration cho User & Trust, Admin Orders/Dashboard cho Order, và `GET /api/v1/requests/:id/candidates` cho Gateway. Thêm dòng Nginx → Message Service theo M06. [Proxy routes](../backend/apps/api-gateway/src/proxy/proxy.constants.ts#L14) · [Candidates controller](../backend/apps/api-gateway/src/candidates/candidates.controller.ts#L28)

### C03 — Order đọc trực tiếp dữ liệu Catalog

- **Vị trí** · **tr. 44** (mục 5.5.1), **tr. 46** (hình), **tr. 47** (mục 5.5.2) và **tr. 103–104** (ADR-002) · Mục 5.5.1, đoạn «không truy vấn trực tiếp dữ liệu … service khác». Mục 5.5.2, đoạn «Prisma client chỉ … truy vấn đúng schema». Đối chiếu dòng Order → Catalog ở 5.4, Hình «Database-per-Service & Kênh tích hợp», ADR-002 và mục 12.2.
- **Vấn đề** · Order có SQL đọc `catalog_service.services` ở bước lấy giá cơ sở và ở nhánh dự phòng khi tạo yêu cầu. Mục 5.4 đã ghi ngoại lệ, trong khi mục 5.5 phủ định ngoại lệ này.
- **Cách sửa** · Mô tả hiện trạng là mỗi dịch vụ sở hữu schema trên PostgreSQL dùng chung, **có ngoại lệ Order đọc schema Catalog để lấy giá tham khảo**. Vẽ cạnh Order → schema Catalog với nhãn «SQL đọc giá cơ sở». Nếu ADR muốn bỏ truy vấn chéo, ghi đó là kiến trúc đích và đưa ngoại lệ hiện tại vào Chương 11. [Estimator](../backend/apps/order-service/src/service-requests/services/pricing-estimator.service.ts#L80) · [Nhánh dự phòng khi tạo nháp](../backend/apps/order-service/src/service-requests/service-requests.service.ts#L77)

### M12 — Hình Admin Dashboard gộp sai ba API

- **Vị trí** · **tr. 49** (hình) và **tr. 48** (đoạn DashboardService) · Mục 5.5.2, hình «Minh chứng không truy vấn chéo cơ sở dữ liệu – Admin Dashboard». Xem bước 1 và nhóm gọi Auth, Bidding, User & Trust, Catalog.
- **Vấn đề** · Hình đưa cả bốn lượt gọi vào `overview` và dùng GET cho `dashboard-ranking`. Mã chia thành ba tuyến, trong đó xếp hạng thợ gọi POST.
- **Cách sửa** · Vẽ `overview` → Auth và Bidding, `top-workers` → POST User & Trust, `top-services` → GET Catalog. Giữ truy vấn Order cục bộ. Nếu hình dùng để minh chứng, ghi rõ bằng chứng áp dụng cho Dashboard. [Controller](../backend/apps/order-service/src/dashboard/dashboard.controller.ts#L25) · [Dashboard service](../backend/apps/order-service/src/dashboard/dashboard.service.ts#L103) · [POST xếp hạng](../backend/apps/user-trust-service/src/workers/workers.controller.ts#L39)

### M11 — Sơ đồ KYC trộn luồng hiện hành với mã cũ

- **Vị trí** · **tr. 57** (dòng AI) và **tr. 46** (hình) · Mục 5.5.4, dòng AI Service «Môi trường thực thi: Redis (AI_REDIS_URL) + RabbitMQ» và hình «Database-per-Service & Kênh tích hợp» ở 5.5.1.
- **Vấn đề** · Bảng và hình mô tả AI phát kết quả KYC về User & Trust qua RabbitMQ. Luồng hiện hành do worker của User & Trust gọi API phân tích qua HTTP rồi lưu kết quả.
- **Cách sửa** · Vẽ User & Trust → RabbitMQ cho job, worker → AI qua HTTP, worker → schema User & Trust để lưu case/job. Nếu giữ DBML hoặc router cũ, chú thích rõ phạm vi thiết kế hoặc lịch sử. [AI entrypoint](../ai/app/main.py#L103) · [KYC worker](../backend/apps/user-trust-service/src/kyc/kyc-worker.service.ts#L89)

### N05 — Còn hướng dẫn soạn thảo

- **Vị trí** · **tr. 44, 59 và 88** · Mở đầu mục 5.5, mở đầu Chương 6 và sau hình luồng truy cập ở 7.2. Tìm «Cần có», «Minh chứng / đầu ra», «Phụ trách soạn» và «Đặt UML Sequence Diagram».
- **Vấn đề** · Các câu là chỉ dẫn làm bài, làm đứt mạch phần nội dung chính.
- **Cách sửa** · Xóa chỉ dẫn sau khi đã đưa nội dung và minh chứng tương ứng vào bài. Ở mở đầu Chương 6, có thể dùng một câu mô tả các luồng mà chương thực sự trình bày.

### N07 — Bảng nhiều trang thiếu nhắc lại hàng tiêu đề

- **Vị trí** · **tr. 26 và 34** (đầu hai bảng Chương 5), **tr. 64–71** (đầu các bảng trạng thái) và **tr. 112** (đầu Bảng 10.1) · Bảng sở hữu dịch vụ 5.2, bảng hợp đồng 5.4, bốn bảng trạng thái 6.5 và Bảng 10.1. Kiểm tra thêm các bảng ở 5.5.4, 7.1 và 7.2 có khung rộng.
- **Vấn đề** · Trang tiếp theo của bảng dài thiếu hàng tiêu đề. Một số bảng có bề rộng khai báo lớn hơn vùng nội dung A4 đứng.
- **Cách sửa** · Bật **Repeat Header Rows**, đặt **AutoFit to Window** rồi điều chỉnh lại cột. Dùng trang ngang nếu nhiều cột hoặc cỡ chữ bị giảm quá mức.

### N09 — Hình còn dấu chọn hoặc quá rộng

- **Vị trí** · **tr. 24, 32, 46 và 49** · Hình 4.1, Hình 5.3 và hai hình ở 5.5.1–5.5.2.
- **Vấn đề** · Hình 4.1/Hình 5.3 có dấu chọn màu xanh. Hình phân vùng dữ liệu và Dashboard rộng khoảng 23,13 cm và 21,48 cm trong XML. Vùng chữ trang đứng khoảng 15,89 cm.
- **Cách sửa** · Xuất lại hình từ công cụ vẽ sau khi bỏ chọn đối tượng. Dùng một trang ngang hoặc chia hình theo luồng. Kiểm tra tránh tràn lề và chữ khó đọc ở mức zoom 100%.

### O02 — Bảng sở hữu dữ liệu thiếu bội số nếu cần làm ERD

- **Vị trí** · **tr. 53** (đầu bảng nguồn chuẩn) và **tr. 99** (bảng nhất quán) · Mục 5.5.4 «Bảng nguồn dữ liệu chuẩn» và bảng «Cấu trúc và cơ chế bảo đảm nhất quán» ở 8.3.
- **Vấn đề** · Bảng hữu ích để xác định service sở hữu dữ liệu. Nếu học phần yêu cầu ERD, bảng chưa thể hiện khóa và bội số.
- **Cách sửa** · Nếu cần ERD, minh họa nhóm Order: một ServiceRequest có nhiều Proposal và tối đa một Order. Ghi rõ khóa ngoại trong schema và ID tham chiếu sang dịch vụ khác. [Order schema](../backend/apps/order-service/prisma/schema.prisma#L64)

## Chương 6 — Các luồng thực thi

### N10 — Lần sai mật khẩu thứ năm chưa trả 429

- **Vị trí** · **tr. 60** (nhánh lỗi) và **tr. 113** (QS-5) · Mục 6.1, đoạn «Nhánh lỗi cơ bản», và Bảng 10.1, QS-5 «khóa lần 5 (429)».
- **Vấn đề** · Lần sai thứ năm ghi nhận khóa rồi vẫn trả 422. Yêu cầu tiếp theo trong thời gian khóa mới bị chặn 429.
- **Cách sửa** · Ghi «Sau 5 lần sai, hệ thống khóa đăng nhập trong 15 phút. Yêu cầu tiếp theo trong thời gian khóa trả HTTP 429». Trong hình, ghi rõ xoay phiên làm refresh token cũ mất hiệu lực. [Luồng đăng nhập](../backend/apps/auth-service/src/login/login-flow.service.ts#L55) · [Bộ đếm và khóa](../backend/apps/auth-service/src/common/security/login-lockout.service.ts#L55)

### M13 — Hai hình KYC và đăng ký dịch vụ gộp sai nhánh

- **Vị trí** · **tr. 60–61** · Mục 6.2, hình «Biểu đồ tuần tự luồng xác thực KYC tài khoản», bước 19. Hình kế tiếp «Biểu đồ tuần tự luồng đăng ký dịch vụ», bước 22–24.
- **Vấn đề** · Chưa tìm thấy Notification nhận `kyc.completed` hoặc `kyc.failed` trong danh sách sự kiện đã đối chiếu. Hình đăng ký dịch vụ vẽ bước kích hoạt dịch vụ trước cả kết quả chấp thuận và từ chối.
- **Cách sửa** · Bỏ mũi tên Notification nhận kết quả KYC trong hình hiện hành hoặc đánh dấu là đề xuất. Giữ đường người dùng tra cứu trạng thái. Trong hình đăng ký dịch vụ, tách **chấp thuận → kích hoạt dịch vụ và khu vực** và **từ chối → ghi kết quả, không kích hoạt**, rồi phát sự kiện tương ứng. [Sự kiện Notification](../backend/apps/notification-service/src/events/event-contracts.ts#L4) · [Luồng duyệt đăng ký](../backend/apps/user-trust-service/src/user-trust-service.service.ts#L3386)

### N11 — Hình Catalog chưa minh họa cache của danh mục

- **Vị trí** · **tr. 62** · Mục 6.3, hình «Sơ đồ tuần tự tra cứu danh mục và tìm kiếm dịch vụ», nhánh `GET /categories`.
- **Vấn đề** · Hình chỉ vẽ Redis cho `GET /services`. Trong mã, cả hai danh sách đều có cache 300 giây.
- **Cách sửa** · Ghi tiền tố `/api/v1` và tuyến công khai. Dùng chung nhánh cache hit/miss cho hai danh sách. Khi Redis lỗi, thêm nhánh đọc PostgreSQL. [Cache danh mục](../backend/apps/catalog-service/src/categories/categories.service.ts#L108) · [Cache dịch vụ](../backend/apps/catalog-service/src/services/services.service.ts#L148)

### N12 — Hình Matching thiếu nhánh lỗi từng phần

- **Vị trí** · **tr. 63** · Mục 6.4, hình ngay sau tiêu đề «Tạo yêu cầu dịch vụ và matching ứng viên». Caption hiện lặp tên hình Catalog.
- **Vấn đề** · Hình gộp luồng thành công và chưa thể hiện phản hồi Gateway khi một upstream lỗi. Nhãn `eligible_workers.ready` thiếu tiền tố.
- **Cách sửa** · Sửa caption theo M23. Thêm nhánh Gateway trả kết quả từng phần kèm `partial` khi upstream phù hợp bị lỗi. Ghi tên đầy đủ `matching.eligible_workers.ready`. [Tổng hợp ứng viên](../backend/apps/api-gateway/src/candidates/candidates-aggregation.service.ts#L35) · [Sự kiện Matching](../backend/apps/matching-service/src/persistence/match-run.repository.ts#L218)

### M16 — Bảng trạng thái Proposal thiếu dòng hết hạn

- **Vị trí** · **tr. 68** (bảng Proposal) và **tr. 64** (bảng vòng) · Mục 6.5, «Bảng trạng thái đề xuất đặt dịch vụ» dòng `proposed` và «Bảng trạng thái vòng đấu giá» dòng `open`.
- **Vấn đề** · Bảng Proposal dẫn tới `expired` nhưng thiếu dòng mô tả trạng thái. Bảng vòng đấu giá thiếu giới hạn gia hạn và chưa nói rằng sửa báo giá cũng có thể kích hoạt gia hạn.
- **Cách sửa** · Thêm dòng **expired** với điều kiện hết hạn và trạng thái kết thúc. Ghi rõ một vòng có thể gia hạn tối đa ba lần, mỗi lần hai phút khi thỏa điều kiện. Trong hình tuần tự, thêm nhánh nguồn Matching và phân biệt scheduler hết hạn vòng với scheduler hết hạn yêu cầu. [Scheduler Proposal](../backend/apps/order-service/src/service-requests/workers/order-deadline-scheduler.service.ts#L137) · [Gia hạn báo giá](../backend/apps/bidding-service/src/bids/bids.service.ts#L39)

### C04 — Sơ đồ tạo bản ghi thanh toán sai thời điểm

- **Vị trí** · **tr. 76** (bảng) và **tr. 78** (hình) · Mục 6.6, bảng dòng «Điều kiện thanh toán» và hình «Sequence thanh toán và cập nhật Wallet ledger», bước 1–3. Tìm «Payment chỉ mở sau khi nhận sự kiện».
- **Vấn đề** · Hình đặt việc tạo Payment và chụp hoa hồng sau `order.completed`. Mã làm hai việc này khi nhận `order.created`. Điều kiện hoàn tất còn có đường kiểm tra đồng bộ qua Order.
- **Cách sửa** · Chia thành ba mốc. (1) `order.created` tạo Payment và chụp số tiền/hoa hồng. (2) `order.completed` hoặc kết quả kiểm tra Order hợp lệ xác nhận đủ điều kiện thanh toán. (3) Chỉ thu theo hành động xác nhận Cash/Point. Sửa cả dòng trong bảng và hình. [Consumer sự kiện Order](../backend/apps/payment-service/src/order-events/order-events.service.ts#L61) · [Mở thanh toán từ API](../backend/apps/payment-service/src/payment-orders/payment-orders.service.ts#L48)

### M14 — Thiếu điểm và timeout bị gộp thành một kết quả

- **Vị trí** · **tr. 52, 58 và 80** · Mục 5.5.3–5.5.5 và 6.6. Tìm «timeout hoặc thiếu nguồn tiền» và xem nhánh lỗi trong hai hình về thanh toán/sổ cái.
- **Vấn đề** · Point bị từ chối có kết quả xác định khác với mất phản hồi. Hình Cash cũng chưa thể hiện rằng Payment đã ghi nhận thành công trước khi thử thu hoa hồng.
- **Cách sửa** · Vẽ **từ chối xác định → failed**, **chưa rõ do timeout → processing và tra cứu cùng operationId**, **hoàn tiền cần xem xét → needs_review theo điều kiện**. Trong nhánh Cash, đặt ghi nhận thành công và outbox trước lần thử thu hoa hồng. [Xử lý Point](../backend/apps/payment-service/src/payment-orders/payment-orders.service.ts#L199) · [Xác nhận Cash](../backend/apps/payment-service/src/payment-orders/payment-orders.service.ts#L86) · [Xử lý hoàn tiền](../backend/apps/payment-service/src/refunds/refunds.service.ts#L240)

### M17 — Chat lẫn ACK, tin nhắn mới và thông báo đẩy

- **Vị trí** · **tr. 81–82** (hình chat) và **tr. 31** (bảng sở hữu) · Mục 6.7, đoạn «trả về ACK và phát sự kiện message.new» và hình «Sơ đồ tuần tự gửi, nhận tin nhắn». Đối chiếu dòng Message Service ở 5.2, cụm «Phát thông báo đẩy».
- **Vấn đề** · Mã ghi tin nhắn trước khi gọi phản hồi và gửi sự kiện socket. ACK và `message.new` có thể tới thiết bị theo thứ tự khác hình. Notification xử lý thông báo từ event `message.created`.
- **Cách sửa** · Sau bước commit, vẽ riêng **ACK cho bên gửi**, **`message.new` tới các phiên hợp lệ của hai bên** và **`message.created` qua RabbitMQ sang Notification**. Ghi `message.read` và `message.read.updated` cho trạng thái đọc. Ở hình tạo hội thoại, ghi route REST, JWT cục bộ và bước kiểm tra phiên với Auth. [Socket.IO](../backend/apps/message-service/src/realtime.ts#L92) · [Lưu tin nhắn](../backend/apps/message-service/src/message.service.ts#L673) · [Chính sách Notification](../backend/apps/notification-service/src/events/notification-policy.ts#L30)

## Chương 7–9 — Triển khai, cơ chế chung và quyết định kiến trúc

### C02 — Kiến trúc VPS không khớp pipeline

- **Vị trí** · **tr. 85 và 92** · Mục 7.1, «Hạ tầng máy chủ và phân bổ dịch vụ», và mục 7.4, «Hạ tầng Production». Tìm `Standard_B2pts_v2` hoặc «ARM64».
- **Vấn đề** · SKU ghi trong báo cáo là ARM64. Pipeline backend build `linux/amd64` và bước preflight yêu cầu host `x86_64`. Hai thông tin không khớp nếu cùng mô tả một lần triển khai.
- **Cách sửa** · Xác nhận SKU, kiến trúc host và digest theo từng máy. Nếu máy đang dùng x86-64, sửa thông số VPS trong cả hai mục. Nếu ARM64 là cấu hình dự kiến hoặc của mốc khác, ghi nhãn và ngày. Giữ thông số ổ đĩa theo dữ liệu thực của nhóm. [Workflow build](../.github/workflows/backend-production.yml#L103) · [Kiểm tra kiến trúc host](../backend/deploy/production/host.py#L792)

### N06 — Câu cấu hình container bị tách thành hai dòng

- **Vị trí** · **tr. 89** · Mục 7.2, «Cô lập container». Tìm «pids_limit.» rồi dấu «).» đứng một mình. Rà thêm tiêu đề các Chương 4, 5, 7 và 11.
- **Vấn đề** · Một dấu đóng ngoặc bị tách thành mục riêng. Cách viết hoa tiêu đề chương chưa đồng nhất.
- **Cách sửa** · Gộp thành «giới hạn số tiến trình bằng `pids_limit`» rồi bỏ gạch đầu dòng rỗng. Dùng cùng một mẫu Heading 1 cho các chương.

### M22 — Tự động rollback được mô tả như bảo đảm

- **Vị trí** · **tr. 91** (hình CI/CD) và **tr. 111** (QS-4) · Mục 7.3, hình «Luồng phát hành backend Production», và mục 10.2, QS-4. Tìm «lập tức dừng phát hành, tự động khôi phục toàn cụm».
- **Vấn đề** · Quay về bản cũ phụ thuộc snapshot, bản phát hành trước và tính tương thích migration. Một số trường hợp cần dừng để recovery.
- **Cách sửa** · Viết «Khi hậu kiểm thất bại, pipeline dừng phát hành và kiểm tra điều kiện khôi phục. Nếu điều kiện đạt, quay về phiên bản trước. Các trường hợp còn lại chuyển sang quy trình recovery». Vẽ rõ hai nhánh thất bại. [Điều phối deployment](../backend/deploy/production/orchestrate.py#L330) · [Khôi phục host](../backend/deploy/production/host.py#L939)

### M18 — Gộp heartbeat của hai luồng SSE

- **Vị trí** · **tr. 97** · Mục 8.2, bảng «Cơ chế giao tiếp», dòng SSE, cụm «phát keepalive mỗi 15s».
- **Vấn đề** · 15 giây là của Bidding. Tracking có heartbeat 25 giây và cơ chế tải bù.
- **Cách sửa** · Ghi **Bidding: keepalive 15 giây**. Ghi **Tracking: heartbeat 25 giây, hỗ trợ tải bù qua `Last-Event-ID`**. Giữ cấu hình proxy chung ở câu riêng. [Bidding SSE](../backend/apps/bidding-service/src/sse/sse.service.ts#L25) · [Tracking SSE](../backend/apps/tracking-service/src/common/stream/timeline-stream.service.ts#L449)

### M20 — Bảng 5.153 dòng thiếu dữ liệu gốc

- **Vị trí** · **tr. 98** · Mục 8.3, đoạn «Cụm dữ liệu có tổng cộng 94 bảng nghiệp vụ và khoảng 5.153 dòng», cùng bảng theo từng schema.
- **Vấn đề** · Tổng 5.153 cộng đúng từ các hàng. Repo có 94 khai báo model Prisma. Chưa có kết quả truy vấn `n_live_tup` để xác nhận số dòng hoặc số bảng trên cụm được báo cáo.
- **Cách sửa** · Thêm ngày chụp, môi trường, tiêu chí đếm và bản xuất truy vấn. Nếu thiếu dữ liệu gốc, giữ «94 model Prisma ở mốc mã nguồn» và bỏ số dòng live khỏi phần kết quả.

### C01 — Khẳng định sáu dịch vụ đã hoạt động tốt

- **Vị trí** · **tr. 102** (khẳng định), **tr. 92** (registry) và **tr. 76–77** (bảng 6.6) · Cuối mục 8.3, «Dữ liệu phân tán và trạng thái vận hành». Tìm «Sáu service Order, Bidding, Matching, Tracking, Payment và Wallet đã được triển khai, kiểm thử và hoạt động tốt». Đối chiếu mục 7.4 và bảng giới hạn 6.6.
- **Vấn đề** · Registry đánh dấu cả sáu là `health-only`. Script phát hành dùng phạm vi này để bỏ qua probe nghiệp vụ riêng. Chưa có bằng chứng trong báo cáo để kết luận nghiệp vụ của cả sáu đang hoạt động tốt trên Production.
- **Cách sửa** · Ghi «Sáu dịch vụ có triển khai nghiệp vụ trong mã nguồn. Phạm vi xác minh phát hành trong registry là health-only». Sau đó ghi kết quả test theo đúng môi trường. Nếu nhóm có smoke test Production, dẫn ngày, release/digest và các nghiệp vụ thực sự đã chạy. [Registry](../backend/deploy/production/services.json#L73) · [Bước xác minh host](../backend/deploy/production/host.py#L907)

## Chương 10–12 và phần cuối

### O03 — Cây chất lượng chưa có kiểm chứng riêng cho bảo trì

- **Vị trí** · **tr. 109–110** · Mục 10.1, Hình 10.1, nhánh «Khả năng bảo trì», và mục 10.2, danh sách QS-1–QS-5.
- **Vấn đề** · Cây chất lượng ưu tiên bảo trì, nhưng các QS hiện có chưa có thước đo riêng cho mục tiêu này. Hình cũng ghi «273+ file kiểm thử trên mỗi PR» mà chưa có lần chạy để đối chiếu.
- **Cách sửa** · Thêm một kịch bản về thay đổi schema hoặc hợp đồng của một dịch vụ và đánh giá phạm vi ảnh hưởng, nếu nhóm đã xác định cách kiểm chứng. Thay số file test bằng mô tả PR CI theo phạm vi thay đổi nếu thiếu log. [PR CI](../.github/workflows/pr-ci.yml#L3)

### M21 — Bảng 10.1 gộp số đo, ước tính và kết quả chưa có nguồn

- **Vị trí** · **tr. 112–113** · Mục 10.2, **Bảng 10.1**, cột «Kết quả đo». Xem từng dòng QS-1–QS-5.
- **Vấn đề** · Một số con số có cấu hình hoặc bản ghi lịch sử hỗ trợ, nhưng bảng không ghi nguồn và môi trường. Riêng khoảng SSE 85–180 ms có cách trình bày mâu thuẫn trong nguồn, phần phương pháp mô tả đây là ước tính.
- **Cách sửa** · Sửa từng ô kết quả như sau.
  - **QS-1** · Ghi 5 s và 15 s là cấu hình timeout với phạm vi áp dụng. Chỉ giữ 71/71 và 0% lỗi 500 khi có log.
  - **QS-2** · Ghi 85–180 ms là **ước tính đầu cuối** theo phương pháp của nguồn, hoặc thay bằng phép đo có log. Dẫn run cho 104/104 nếu có. [Phương pháp ước tính SSE](../backend/docs/reports/bidding-sse-phase3-remediation.md#L275)
  - **QS-3** · Ghi benchmark chat chạy Socket.IO local với PostgreSQL Seoul, 25 tin nhắn và 5 lần gửi lại. Dẫn số đo và phạm vi mẫu. Chỉ giữ «36 unit» và «0% lỗi» khi có kết quả chạy tương ứng. [Benchmark chat](../backend/apps/message-service/test/benchmark-socket-ack.spec.ts#L118)
  - **QS-4** · Ghi rõ **22/22 preflight**, **266 đạt, 2 bỏ qua trong 268 bài kiểm thử** thuộc bản ghi thử nghiệm ngày 13/11/2026. [Kết quả kiểm thử](payment-service/evidence/payment-recovery-2026-11-13.md#L17)
  - **QS-5** · Dẫn run cho 50/50 và giới hạn «100%» vào tập tình huống được đo. Sửa cách ghi 429 theo N10.

### M03 — Chương 11 vẫn là dàn ý

- **Vị trí** · **tr. 114** · Mục 11.1 «Rủi ro và hạn chế», mục 11.2 «Nợ kĩ thuật và hướng cải tiến». Tìm «c mnnnnnnnnhỉ», «Minh chứng / đầu ra» và «Phụ trách soạn: Đạt».
- **Vấn đề** · Cả hai mục còn là hướng dẫn viết. Chưa có bảng đánh giá rủi ro và việc cần sửa.
- **Cách sửa** · Mục 11.1 ghi mỗi rủi ro theo **bằng chứng, tác động, biện pháp, người theo dõi**. Có thể bắt đầu từ kiến trúc VPS và giới hạn probe ở C01–C02. Mục 11.2 ghi **nợ kỹ thuật, lý do chấp nhận, hướng xử lý, ưu tiên**, bắt đầu từ truy vấn Order → Catalog ở C03.

### M04 — Mục tài liệu tham khảo trống

- **Vị trí** · **tr. 117** · Cuối tài liệu, ngay sau Bảng 12.2, tiêu đề «Tài liệu tham khảo». Các dẫn chiếu cần kiểm tra gồm «Theo báo cáo triển khai» ở 8.3 và «Theo quyết định ngày 08/11/2026» ở 6.6.
- **Vấn đề** · Không có mục tài liệu nào dưới tiêu đề. Người đọc không tra được nguồn nhận định kỹ thuật, số đo và quyết định phạm vi.
- **Cách sửa** · Liệt kê nguồn arc42/C4 nếu đã dùng, tài liệu kỹ thuật, mốc repo, quyết định nghiệp vụ và báo cáo kiểm thử đã trích. Gắn ký hiệu tham chiếu vào đúng đoạn hoặc ô bảng. [Quyết định phạm vi demo](payment-service/PO-DECISIONS.md#L1)

### M05 — Thiếu phần tổng kết đối chiếu mục tiêu

- **Vị trí** · **tr. 117** · Phần cuối, sau Chương 12 và trước «Tài liệu tham khảo». Đối chiếu mục tiêu ở 1.1.2 và kết quả ở 10.2.
- **Vấn đề** · Tài liệu đi từ thuật ngữ thẳng đến danh mục nguồn. Người đọc phải tự suy ra mục tiêu nào đã đạt.
- **Cách sửa** · Nếu mẫu học phần cho phép, thêm phần tổng kết ngắn. Với mỗi mục tiêu chính, nêu phần đã làm được, bằng chứng tương ứng, giới hạn hiện tại và nội dung nhóm ưu tiên cải tiến.
