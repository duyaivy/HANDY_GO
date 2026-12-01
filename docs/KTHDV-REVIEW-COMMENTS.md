# Comment biên tập báo cáo KTHDV — HandyGo

**Tài liệu rà soát** [KTHDV.docx](KTHDV.docx) · 41 bảng Word, 21 hình nội dung, hai logo bìa và 32 mục nội dung.

**Cách dùng.** Tìm theo số trang, mục và tên bảng hoặc hình. Chép câu góp ý ngay dưới vị trí. Các vị trí cần nhiều thao tác có danh sách đánh số để dễ giao từng việc. Số trang theo Microsoft Word. Nếu đếm từ bìa, cộng một vào số trang ghi dưới đây.

**Ưu tiên sửa.** Rút bảng giao tiếp ở **B18**, gộp năm bảng dữ liệu ở **B19–B23**, sửa sơ đồ kiến trúc **H06** và thanh toán **H17**, rồi kiểm tra số liệu **B39**, máy chủ **N24** và phạm vi triển khai **N26**. [Bằng chứng kỹ thuật](KTHDV-AUDIT-REPORT.md)

## 1. Comment cho bảng

### B01 · Bìa, bảng logo và tên trường/khoa

Canh hai logo hai bên khối «Trường Đại học Bách khoa / Khoa Công nghệ Thông tin». Kiểm tra chúng có cùng chiều cao và còn rõ khi in A4.

### B02 · Bìa, bảng danh sách nhóm

Giữ ba cột họ tên, MSSV và lớp học phần. Điền nhiệm vụ của từng người ở bảng phân công tr. 1 để bìa gọn.

### B03 · Tr. 1 · Bảng phân công nhiệm vụ, cột «Các nhiệm vụ»

1. Điền cột «Các nhiệm vụ» theo mục và sản phẩm của từng người. Ví dụ, ghi «Soạn §6.6 — Thanh toán, ví điểm và hoàn tiền, kèm sơ đồ tuần tự».
2. Đối chiếu người thực tế soạn §5.3 và §7.4 trước khi điền đánh giá «Đã hoàn thành». [Bảng phân công đã đối chiếu](KTHDV-PHAN-CONG.md)

### B04 · Tr. 8–9 · §1.2.2, Bảng 1.1 «Yêu cầu cốt lõi», FR-11/FR-12

1. Giữ FR-11 «Quản lý chuyên môn, dịch vụ và khu vực hoạt động».
2. FR-12 đang trùng nguyên văn. Nếu nhóm xác nhận yêu cầu báo giá bị thiếu, đổi FR-12 thành «Thợ tiếp nhận yêu cầu phù hợp và gửi báo giá». Giữ mã FR-12 để dễ dẫn chiếu.

### B05 · Tr. 10 · §1.3, Bảng 1.2 «Mục tiêu chất lượng và thứ tự ưu tiên»

1. Rút mỗi dòng còn tên thuộc tính và mục tiêu. Ví dụ «Bảo mật — chặn giả mạo danh tính và bảo vệ phiên đăng nhập».
2. Thêm cột «Kịch bản kiểm chứng», điền QS-5 cho bảo mật. Với khả năng bảo trì, ghi tiêu chí hoặc để nhóm xác nhận kịch bản.

### B06 · Tr. 11 · §1.4, Bảng 1.3 «Ma trận các bên liên quan»

Tách ý theo hai cột. Ví dụ, ở dòng «Khách hàng», cột kỳ vọng ghi «Nhận báo giá rõ ràng», cột mối quan tâm kiến trúc ghi «Xem báo giá mới kịp thời». Xóa cụm bị lặp giữa hai ô.

### B07 · Tr. 12–13 · §2.1, Bảng 2.1 «Ràng buộc công nghệ»

1. Rút dòng Backend về «NestJS, TypeScript → chia module và dịch vụ theo miền». Làm tương tự cho các dòng còn lại, mỗi dòng giữ một hệ quả thiết kế.
2. Dòng Mobile ghi «React Native trên Expo». Câu «Mọi yêu cầu đi qua API Gateway» sửa thành «Các API nghiệp vụ chính đi qua Gateway. Hai tuyến chat đi qua Nginx đến Message Service».

### B08 · Tr. 14 · §2.2, Bảng 2.2 «Ràng buộc nguồn lực, thời gian và phạm vi»

1. Giữ ba ràng buộc riêng là nhân lực nhóm, thời hạn đồ án và tài nguyên VPS. Ghi giới hạn thanh toán ở mức demo/sandbox.
2. Ở dòng «Hạ tầng VPS hạn chế», giữ lý do phải phân bổ tài nguyên và dẫn §7.1 cho vị trí từng dịch vụ.

### B09 · Tr. 16–17 · §2.3.2, Bảng 2.3 «Các cổng tích hợp bên ngoài»

1. Rút mỗi dòng còn tên đối tác, việc HandyGo dùng và mức đã kiểm chứng. Ví dụ «FCM — gửi push — có adapter, cần bật cấu hình để gửi».
2. Dòng VNPay ghi «IPN xác minh chữ ký và cập nhật nạp điểm. Return hướng dẫn tra cứu kết quả». Cụm «Đang hoạt động» chỉ giữ ở nơi có log hoặc kiểm thử đúng môi trường.

### B10 · Tr. 18 · §3.1, Bảng 3.1 «Trong phạm vi»

Điền STT 2–7. Mỗi dòng giữ một nhóm nghiệp vụ, ví dụ «Thanh toán và ví — nạp điểm, thanh toán đơn và hoàn tiền». Dẫn Bảng 1.1 cho danh sách chức năng.

### B11 · Tr. 18 · §3.1, Bảng 3.2 «Ngoài phạm vi»

Giữ ba việc ngoài phạm vi gồm thực hiện sửa chữa, giao nhận tiền mặt và vận hành nhà cung cấp. Ở dòng thứ ba, viết «Việc vận hành các nền tảng tích hợp do nhà cung cấp phụ trách» rồi dẫn Bảng 2.3.

### B12 · Tr. 19 · §3.2, Bảng 3.3 «Các mối quan hệ trong sơ đồ ngữ cảnh»

1. Bỏ các dòng khách, thợ và Admin đang nhắc lại mũi tên trong Hình 3.1.
2. Nếu giữ bảng, dùng phần còn lại để bổ sung chi tiết hình chưa ghi, ví dụ «Ứng dụng → Mapbox: tọa độ và truy vấn địa chỉ».

### B13 · Tr. 21 · §4.1, Bảng 4.1 «Phân chia các Microservices theo nghiệp vụ»

Bảng này lặp danh sách 11 dịch vụ ở §5.2. Bỏ bảng và thay bằng 2–3 câu nêu vì sao tách Order, Bidding và Wallet thành các dịch vụ riêng, cùng chi phí xử lý lỗi và phối hợp dữ liệu phát sinh.

### B14 · Tr. 22 · §4.2, Bảng 4.2 «Các mẫu kiến trúc và trade off»

Rút xuống các đánh đổi ảnh hưởng trực tiếp đến đồ án. Ví dụ «HTTP dễ lấy phản hồi ngay nhưng dịch vụ gọi phụ thuộc thời gian chờ của dịch vụ đích» và «RabbitMQ giảm phụ thuộc trực tiếp nhưng trạng thái liên dịch vụ có thể cập nhật trễ». Dẫn §9.2 cho so sánh phương án.

### B15 · Tr. 23 · §4.3.2, Bảng 4.3 «Chức năng và vai trò chính của AI Service»

1. Thay bảng nhỏ bằng ba gạch đầu dòng. Ghi «User & Trust gọi AI để hỗ trợ KYC», «Matching gọi AI để xếp hạng ứng viên» và «Order gọi AI để ước tính giá».
2. Bỏ các mô tả đã có ở sơ đồ Chương 6.

### B16 · Tr. 26–31 · §5.2, «Bảng tổng hợp service ownership»

1. Dùng bốn cột «Dịch vụ», «Trách nhiệm», «Dữ liệu sở hữu» và «Tương tác chính». Bỏ hai cột đầu vào/đầu ra dài đang lặp hợp đồng ở §5.4.
2. Ví dụ dòng Matching ghi «Xếp hạng thợ / lưu lần chạy và kết quả / lưu tối đa 20, trả tối đa 5 cho khách». Dòng Message ghi «phát `message.created` cho Notification xử lý» thay cho «phát thông báo đẩy».

### B17 · Tr. 33–34 · §5.3, bảng «Phân rã thành phần thực tế của Auth Service»

1. Ở dòng «Auth Data Access», đổi `schema: auth` thành `schema: auth_service`.
2. Giữ tên thành phần và một nhiệm vụ chính, ví dụ «User-Trust RPC Client — kiểm tra trạng thái hồ sơ». Xóa mô tả đang lặp nguyên nhãn trong Hình 5.3.

### B18 · Tr. 34, dòng event ở tr. 42 · §5.4, «Bảng quan hệ và hợp đồng giao tiếp giữa các dịch vụ»

1. Gộp các dòng Gateway → Auth, User & Trust, Catalog… thành một câu trước bảng. Ghi thêm ngoại lệ Nginx → Message Service cho chat.
2. Rút 41 dòng còn khoảng 8 dòng minh họa các giao tiếp quan trọng. Gộp `bid.submitted`, `bid.revised`, `bid.withdrawn` vào một dòng «thay đổi báo giá».
3. Giữ riêng `service_request.published` vì đây là event khởi động Matching và Bidding. Sửa dòng `order.created` thành «Order phát → Bidding nhận». Dẫn Chương 6 hoặc tài liệu API cho payload, endpoint và lỗi chi tiết.

### B19 · Tr. 53 · §5.5.4, phần bảng Auth và User & Trust

1. Gộp **năm bảng đang tách ở tr. 53–57** thành **một bảng**. Giữ một caption, cho Word tự ngắt trang và bật **Repeat Header Rows** để tiêu đề cột lặp ở đầu trang sau.
2. Dùng bốn cột «Dịch vụ», «Dữ liệu phụ trách», «Schema và bảng chính», «Ghi chú liên dịch vụ».
3. Ví dụ **Auth** ghi «Tài khoản, OTP, phiên đăng nhập» và `auth_service` gồm `accounts`, `otp_challenges`, `refresh_sessions`. Ở cột ghi chú, nêu `user_id` tham chiếu hồ sơ do User & Trust quản lý.
4. Dòng **User & Trust** ghi «Hồ sơ khách/thợ và KYC» và `user_trust_service` gồm `users`, `worker_profiles`, `kyc_cases`. Các bảng phục vụ gửi/nhận sự kiện đã có ở §5.5.3 nên có thể bỏ khỏi hai dòng này.

### B20 · Tr. 54 · §5.5.4, phần bảng Catalog, Order và Bidding

1. Đưa Catalog, Order và Bidding vào ba dòng tiếp theo của bảng gộp ở §5.5.4. Giữ lần lượt `categories/services`, `service_requests/booking_proposals/orders` và `bidding_rounds/bids`.
2. Dòng Catalog sửa câu «Order … chỉ lưu service_id». Ghi thêm «Order có đọc trực tiếp `catalog_service.services` khi lấy giá tham khảo». [Truy vấn trong Order](../backend/apps/order-service/src/service-requests/services/pricing-estimator.service.ts#L80)

### B21 · Tr. 55 · §5.5.4, phần bảng Matching và Tracking

1. Ở dòng Matching, đổi «bảng xếp hạng đề xuất (Top 5)» thành «Lưu tối đa 20 kết quả xếp hạng, trả tối đa 5 cho khách». Ghi `service_request_projections` là bản sao yêu cầu do Order sở hữu.
2. Ở dòng Tracking, ghi `tracking_events` lưu lịch sử theo sự kiện, còn `tracking_flows` lưu thông tin theo dõi có cập nhật. Đưa hai dòng vào bảng gộp ở §5.5.4.

### B22 · Tr. 56 · §5.5.4, phần bảng Payment và Wallet

1. Đưa hai dòng này vào bảng gộp ở §5.5.4. Dòng Payment ghi «Thanh toán, quyết toán và hoàn tiền» với `payments`, `payment_settlements`, `refunds`. Dòng Wallet ghi «Số dư, khoản giữ và sổ cái» với `wallets`, `wallet_holds`, `wallet_transactions`.
2. Chuyển phần diễn giải ghi sổ, retry và `operationId` sang §6.6.

### B23 · Tr. 57 · §5.5.4, phần bảng Notification, Message và AI

1. Đưa Notification và Message vào cuối bảng gộp ở §5.5.4. Notification giữ `notifications` và `device_tokens`. Message giữ `conversations`, `messages` và trạng thái đọc.
2. Tách AI xuống một đoạn dưới bảng. Ghi «Worker User & Trust gọi AI qua HTTP và lưu kết quả KYC». Nếu giữ DBML hoặc hình Redis/RabbitMQ cũ, ghi rõ đó là thiết kế hoặc lịch sử.

### B24 · Tr. 64 · §6.5, «Bảng trạng thái vòng đấu giá»

1. Rút bảng còn ba cột «Trạng thái hiện tại», «Điều kiện chuyển», «Trạng thái tiếp theo». Ví dụ dòng `open` ghi «Hết giờ → `closed` nếu còn báo giá hiệu lực, `no_bid` nếu hết báo giá».
2. Đưa quy tắc gia hạn hai phút, tối đa ba lần, thành một ghi chú dưới bảng.

### B25 · Tr. 66 · §6.5, «Bảng trạng thái báo giá»

1. Giữ năm trạng thái `active`, `withdrawn`, `expired`, `selected`, `rejected`. Mỗi dòng ghi điều kiện phân biệt, ví dụ «`selected` khi Order được tạo từ báo giá này».
2. Chuyển tên event, quy tắc CAS và tăng phiên bản xuống một ghi chú kỹ thuật.

### B26 · Tr. 68 · §6.5, «Bảng trạng thái đề xuất đặt dịch vụ»

1. Thêm hàng `expired` vì dòng `proposed` đã dẫn tới trạng thái này. Ghi rõ đề xuất hết hạn khi qua thời hạn áp dụng và đánh dấu đây là trạng thái kết thúc.
2. Gộp phần mô tả và thao tác. Ví dụ «Thợ chấp nhận đề xuất hợp lệ → `finalized` và tạo đơn».

### B27 · Tr. 71 · §6.5, «Bảng trạng thái đơn hàng»

1. Rút mỗi hàng còn trạng thái đơn, ai thực hiện và hành động dẫn đến trạng thái tiếp theo. Ví dụ «`confirmed` → thợ bắt đầu → `in_progress`».
2. Tách `paymentState` xuống ghi chú. Giữ một ghi chú riêng cho cửa sổ khiếu nại, làm lại và hoàn tiền.

### B28 · Tr. 76 · §6.6, bảng «Phạm vi và trạng thái», dòng điều kiện và phương thức

1. Sửa ô «Điều kiện thanh toán» thành «`order.created` tạo bản ghi Payment và chốt hoa hồng. Đơn hoàn tất thì đủ điều kiện thanh toán».
2. Giữ hai phương thức Cash/Point và quy tắc hoa hồng trong bảng. Đưa trình tự ghi sổ sang hình tr. 78.

### B29 · Tr. 77 · §6.6, phần bảng tiếp theo, dòng «Hoàn tiền», «Nạp điểm», «Triển khai»

1. Nối ba dòng «Hoàn tiền», «Nạp điểm» và «Triển khai» vào cuối bảng tr. 76. Dùng chung caption và lặp tiêu đề khi qua trang.
2. Dòng «Nạp điểm» ghi môi trường demo/mock hoặc VNPay sandbox. Dòng «Triển khai» ghi đúng môi trường đã test và dẫn log nếu có.

### B30 · Tr. 85 · §7.1, bảng «Nút triển khai»

Giữ một hàng mỗi VPS, gồm nút, nhóm dịch vụ và địa chỉ WireGuard. Ví dụ «VPS4 — Message Service — 10.77.0.4». Xóa danh sách phân bổ lặp trong đoạn ngay trước hoặc sau bảng.

### B31 · Tr. 85 · §7.1, bảng «Dịch vụ ngoài cụm VPS»

Ở bảng triển khai, giữ PostgreSQL/Supabase, RabbitMQ, Redis, AI và frontend vì chúng cho biết hạ tầng đặt ở đâu. Gộp Cloudinary, Mapbox, FCM, Gmail và VNPay thành một câu dẫn sang Bảng 2.3.

### B32 · Tr. 87 · §7.2, bảng «Môi trường triển khai»

Ở mỗi hàng, ghi môi trường dùng để làm gì và phạm vi đã kiểm tra. Ví dụ «Development — Compose cục bộ» và «Production — probe theo registry». Xác nhận với nhóm dòng Staging trước khi ghi là có hay chưa có.

### B33 · Tr. 94 · §8.1, Bảng 8.1 «Phạm vi phân quyền»

1. Rút các ô «Tương tự Khách hàng» thành một ghi chú về quyền dùng chung.
2. Giữ điều kiện phân quyền đặc thù, ví dụ quyền của chủ hồ sơ, thợ đã qua KYC, Admin duyệt hoàn tiền và hai thành viên hội thoại.

### B34 · Tr. 96–97 · §8.2, «Bảng cơ chế giao tiếp»

1. Giữ đúng bốn dòng HTTP, RabbitMQ, SSE và Socket.IO. Mỗi dòng ghi một ví dụ và một cơ chế xử lý lỗi, chẳng hạn «Tracking SSE — mất kết nối — gửi lại từ Last-Event-ID».
2. Tách heartbeat thành Bidding 15 giây và Tracking 25 giây.

### B35 · Tr. 98 · §8.3, bảng «Schema PostgreSQL, Bảng nghiệp vụ, Số dòng ước lượng»

1. Đặt nguồn ngay dưới bảng, gồm môi trường, ngày truy vấn và chỉ số `n_live_tup`. Ví dụ «Snapshot Supabase ngày …, số dòng ước lượng theo …».
2. Nếu nhóm thiếu bản xuất truy vấn, đổi cột «Bảng nghiệp vụ» thành «Model Prisma» cho số 94 đã đếm và bỏ cột số dòng ước lượng.

### B36 · Tr. 99 · §8.3, bảng «Cấu trúc và cơ chế bảo đảm nhất quán»

Giữ ba ví dụ khác nhau là unique chặn báo giá trùng, outbox giữ sự kiện của Order và ledger lưu bút toán của Wallet. Viết mỗi ví dụ theo dạng «vấn đề → cơ chế → kết quả». Dẫn §5.5.4 cho tên bảng.

### B37 · Tr. 102 · §9.1, Bảng 9.1 «Danh mục các quyết định kiến trúc»

Để giảm một bảng, chuyển mã ADR và cột «Quyết định» của Bảng 9.1 vào Bảng 9.2. Giữ 9.1 làm đoạn dẫn hai câu hoặc giữ danh mục ngắn chỉ có mã và tên, tùy mẫu báo cáo.

### B38 · Tr. 103 · §9.2, Bảng 9.2 «Phân tích các quyết định kiến trúc»

1. Mỗi ADR giữ vấn đề, phương án, lựa chọn và đánh đổi. Ví dụ ADR-002 ghi «Schema riêng trên cùng PostgreSQL giúp phân rõ dữ liệu, nhưng còn ngoại lệ Order đọc giá Catalog».
2. ADR-003 thay «phản hồi mượt mà» bằng lý do cụ thể về phân phối sự kiện và chi phí xử lý lỗi.

### B39 · Tr. 112–113 · §10.2, Bảng 10.1, cột «Kết quả đo»

1. Thêm nguồn, phiên bản và môi trường bên cạnh số đo. Ghi SSE 85–180 ms là **ước tính** theo phương pháp của tài liệu được dẫn.
2. Với QS-4, gắn 22/22 preflight và 266 đạt, 2 bỏ qua với bản ghi ngày 13/11/2026.
3. Với 71/71, 104/104 và 50/50, bổ sung log hoặc chuyển sang «chưa có bằng chứng kèm theo».

### B40 · Tr. 114 · §12.1, Bảng 12.1 «Thuật ngữ nghiệp vụ»

Giữ các cặp dễ nhầm như Request/Order và Bid/Proposal. Ví dụ «Proposal là đề xuất điều khoản đặt thợ trước khi tạo đơn». Đổi lỗi «Sổ các» thành «Sổ cái».

### B41 · Tr. 115 · §12.2, Bảng 12.2 «Thuật ngữ kỹ thuật»

Sửa caption thành «Danh mục thuật ngữ kỹ thuật và kiến trúc của HandyGo». Giữ từ được dùng trong bài như SSE, ADR và C4. Viết tên đầy đủ ở lần đầu xuất hiện rồi dùng chữ viết tắt nhất quán.

## 2. Comment cho hình và sơ đồ

### H01 · Bìa, logo Trường Đại học Bách khoa

Logo Trường Đại học Bách khoa đang ở bên trái tên trường. Giữ vị trí theo mẫu học phần, dùng bản rõ hơn nếu chữ trên logo bị nhòe khi in.

### H02 · Bìa, logo Khoa CNTT

Cân chiều cao logo Khoa CNTT với logo trường. Giữ tỉ lệ ảnh khi thay đổi kích thước để logo khỏi bị kéo méo.

### H03 · Tr. 8 · §1.2.1, Hình 1.1 «Use Case tổng quan»

1. Đổi nhãn «End-users» thành «Khách chưa đăng nhập». Nối tác nhân này với ca «Tra cứu và tìm kiếm dịch vụ».
2. Gộp các oval nhỏ thành nhóm theo vai trò, ví dụ các thao tác của thợ vào «Quản lý hồ sơ và công việc». Kiểm tra đường nối có thể đọc ở khổ A4.

### H04 · Tr. 19 · §3.2, Hình 3.1 «Sơ đồ ngữ cảnh»

1. Thêm tác nhân «Khách chưa đăng nhập» và mũi tên «Tra cứu danh mục».
2. Nếu Hình 3.1 bao quát nạp điểm, thêm «VNPay Sandbox» với nhãn «Nạp điểm». Giữ chi tiết chữ ký, IPN và Return ở Bảng 2.3.

### H05 · Tr. 24 · §4.3.3, Hình 4.1 «Chiến lược triển khai hệ thống»

1. Hình 4.1 và hình §7.1 cùng giải thích cách hệ thống được triển khai. Có thể bỏ hình này và dẫn đến §7.1. Nếu giữ, chỉ để các khối Nginx, Gateway, nghiệp vụ và AI ở mức tổng quan.
2. Xuất lại ảnh từ công cụ vẽ để bỏ các dấu chọn màu xanh.

### H06 · Tr. 25 · §5.1, Hình 5.1 «Kiến trúc tổng quan»

1. Bỏ nhãn lặp «[Container: NestJS]» trong từng ô dịch vụ. Ghi «Các dịch vụ backend dùng NestJS» một lần trong chú giải.
2. Vẽ một khối «PostgreSQL trên Supabase» **ngoài cụm VPS** theo §7.1. Đặt các schema nghiệp vụ bên trong khối đó và bỏ cách vẽ mỗi schema thành một container DB riêng trên VPS.
3. Sửa đường chat thành **Ứng dụng → Nginx → Message Service**. Bỏ nét đang chạy ngang qua Payment DB. Giữ tuyến Gateway cho các API nghiệp vụ đi theo nhánh riêng. [Tuyến REST hội thoại](../backend/deploy/production/nginx/handygo.conf#L97) · [Tuyến Socket.IO](../backend/deploy/production/nginx/handygo.conf#L120)
4. Dời Message sang gần Nginx và gom các đường truy cập dữ liệu về một phía. Cho đường chat, đường SQL và đường sự kiện đi theo các hướng khác nhau để tránh đè lên nhau khi in A4.

### H07 · Tr. 32 · §5.3, Hình 5.3 «Thành phần Auth Service»

1. Đổi nhãn «schema: auth» thành `auth_service`. Đổi nhãn `/otp`, `/reset` thành tên nhóm chức năng hoặc endpoint thật như `verify-email`, `reset-password`.
2. Giữ Auth API, OTP, phiên đăng nhập, Prisma, RPC và outbox. Xuất lại hình để bỏ viền hoặc dấu chọn từ trình vẽ.

### H08 · Tr. 46 · §5.5.1, hình «Database-per-Service & Kênh tích hợp»

1. Rút hình còn một khối PostgreSQL, các schema cần minh họa và vài kết nối quan trọng. Gom đường RabbitMQ bằng chú giải thay cho nhiều nét đan nhau.
2. Vẽ cạnh «Order → Catalog schema — SQL đọc giá». Đổi đường KYC thành «KYC worker → AI qua HTTP» và «Worker → schema User & Trust để lưu kết quả».

### H09 · Tr. 49 · §5.5.2, hình «Admin Dashboard»

1. Tách ba tuyến có mục đích khác nhau. `overview` lấy số liệu từ Auth và Bidding, `top-workers` POST sang User & Trust, còn `top-services` GET sang Catalog.
2. Nếu hình vẫn dày, thay bằng bảng ba dòng «API / nơi lấy dữ liệu / kết quả». Ghi rõ ví dụ này áp dụng cho Admin Dashboard.

### H10 · Tr. 52 · §5.5.3, hình «Luồng thanh toán / hoàn tiền đảm bảo Idempotency & Ledger»

1. Bỏ các bước Cash/Point trùng hình tr. 78 và dẫn §6.6.
2. Nếu cần giữ một hình ở đây, chỉ vẽ «Payment gửi yêu cầu → Wallet ghi sổ → Payment tra lại cùng `operationId` khi chưa rõ kết quả». Chuyển trạng thái hoàn tiền chi tiết về §6.6.

### H11 · Tr. 59 · §6.1, hình đăng ký, đăng nhập và refresh token

1. Giữ chung ba luồng đăng ký, đăng nhập và refresh, nhưng phân nhóm bằng tiêu đề trong hình.
2. Thêm một nhánh lỗi tiêu biểu cho mỗi nhóm, ví dụ gửi OTP thất bại, thông tin đăng nhập sai hoặc refresh token cũ bị từ chối.

### H12 · Tr. 60 · §6.2, hình «Xác thực KYC tài khoản», bước 19

1. Ở bước 19, bỏ mũi tên Notification nhận kết quả KYC nếu chưa có bằng chứng consumer tương ứng.
2. Vẽ client gọi API tra cứu trạng thái sau khi hồ sơ vào hàng đợi. Giữ bước Admin xét duyệt tách khỏi bước AI phân tích.

### H13 · Tr. 61 · §6.2, hình «Đăng ký dịch vụ», bước 22–24

1. Tách bước 22–24 thành hai nhánh. **Chấp thuận** → cập nhật dịch vụ và khu vực hoạt động. **Từ chối** → ghi kết quả và giữ nguyên dịch vụ đang có.
2. Ghi tên event chấp thuận/từ chối ở cuối nhánh tương ứng theo contract.

### H14 · Tr. 62 · §6.3, hình «Tra cứu danh mục và tìm kiếm dịch vụ»

1. Thêm mũi tên Redis cho cả `GET /api/v1/categories` và `GET /api/v1/services`. Ghi TTL 300 giây cho danh sách.
2. Vẽ hai tình huống cache có dữ liệu và cache miss/lỗi. Tình huống thứ hai đọc PostgreSQL trước khi trả kết quả.

### H15 · Tr. 63 · §6.4, hình tạo yêu cầu và Matching đang dùng caption của Catalog

1. Đổi caption trùng Catalog thành «Tạo yêu cầu dịch vụ và ghép thợ».
2. Giữ hai bước tạo nháp và công bố. Ghi rõ công bố mới khởi động Matching, dịch vụ lưu tối đa 20 và trả tối đa 5.
3. Thêm nhánh Gateway trả `partial` khi một upstream gặp lỗi. Ví dụ, nếu Matching lỗi, vẫn hiển thị báo giá nhận được từ Bidding.

### H16 · Tr. 64 · §6.5, hình «Vòng đấu giá, thương lượng, tạo order»

1. Giữ ba đoạn báo giá, đề xuất đặt thợ và tạo đơn. Rút các mũi tên đổi trạng thái đã có trong bảng ngay sau hình.
2. Thêm nhánh đề xuất từ kết quả Matching và nhánh Proposal bị từ chối/hết hạn. Ghi rõ ai thực hiện ở mỗi nhánh.

### H17 · Tr. 78 · §6.6, hình «Sequence thanh toán và cập nhật Wallet ledger», bước 1–3

1. Sửa bước 1–3 thành `order.created` → tạo Payment và chốt hoa hồng. Sau đó mới ghi mốc đơn hoàn tất để mở thanh toán.
2. Tách nhánh Cash và Point. Cash ghi nhận đã nhận tiền rồi mới thử thu hoa hồng. Point thiếu số dư là thất bại xác định.
3. Với timeout, thêm bước kiểm tra lại bằng cùng `operationId`. Đưa hoàn tiền vào nhánh riêng hoặc dẫn tới hình/đoạn hoàn tiền.

### H18 · Tr. 81 · §6.7, hình «Khởi tạo hội thoại và thiết lập kết nối»

1. Thêm `POST /api/v1/conversations` ở mũi tên tạo hội thoại và ghi hai bên tham gia được xác định từ `bidId`.
2. Trước bước join thành công, thể hiện Message kiểm tra JWT/phiên Auth và quyền đọc hội thoại. Giữ một nhánh lỗi khi phiên hoặc quyền không hợp lệ.

### H19 · Tr. 82 · §6.7, hình «Gửi, nhận tin nhắn»

1. Sau khi lưu tin nhắn, vẽ ACK về thiết bị gửi và `message.new` tới các phiên của hai bên dưới dạng hai luồng. Bỏ thứ tự nhận cố định giữa hai tín hiệu.
2. Vẽ `message.created` sang Notification qua RabbitMQ. Giữ một nhánh gửi lại cùng ID và một nhánh tải bù sau khi kết nối lại.

### H20 · Tr. 84 · §7.1, hình «Sơ đồ triển khai HANDYGO»

1. Dùng hình này làm hình triển khai chính. Vẽ Nginx trên VPS1 nối tới Message trên VPS4 và gom các nền tảng cloud ở ngoài khung VPS.
2. Để thông số máy, địa chỉ riêng và danh sách dịch vụ đầy đủ ở bảng tr. 85.

### H21 · Tr. 87 · §7.2, Hình 71 «Luồng truy cập từ người dùng…»

1. Bỏ chữ «Quy trình CI/CD» đang dính cuối caption và đánh số hình đúng chương.
2. Nếu gộp với hình tr. 84, chỉ mang sang các đường thực sự bổ sung như nhánh đến Message hoặc đường mạng riêng. Hình CI/CD để ở §7.3.

### H22 · Tr. 91 · §7.3, hình «Luồng phát hành backend Production»

1. Thêm một nút quyết định «Migration đã được duyệt?» trước bước áp dụng thay đổi DB.
2. Sau hậu kiểm vẽ hai nhánh lỗi. Có bản trước tương thích thì rollback, các trường hợp còn lại chuyển recovery theo quy trình.

### H23 · Tr. 109 · §10.1, Hình 10.1 «Cây chất lượng»

1. Giữ tên năm thuộc tính và thứ tự ưu tiên. Thêm mã QS vào nhánh liên quan, ví dụ bảo mật → QS-5.
2. Bỏ số «273+ file kiểm thử trên mỗi PR» khỏi hình nếu nhóm chưa có log để dẫn. Số đo chi tiết đưa về Bảng 10.1.

## 3. Comment cho nội dung

### N01 · Tr. 2, 5 và 6 · Mục lục, danh mục hình và danh mục bảng

1. Đổi các caption nhập tay «5x», «6.x», «7x» thành caption tự đánh số theo chương.
2. Dùng Update Field cho mục lục, danh mục hình và danh mục bảng sau khi sửa nội dung. Kiểm tra các hình KYC, đăng ký dịch vụ, Matching và vòng báo giá đã xuất hiện.

### N02 · Bìa và tr. 25 · Header bìa và ngắt section ngang quanh Hình 5.1

1. Xóa «PBL5: DỰ ÁN KỸ THUẬT MÁY TÍNH» trong Header bìa.
2. Kiểm tra số trang trước và sau section ngang của Hình 5.1. Áp dụng cùng kiểu chữ Heading 1 và caption cho các chương.

### N03 · Tr. 7 · §1.1.1–1.1.2, «Tổng quan» và «Mục tiêu»

1. Ở tổng quan, bỏ câu thứ hai đang lặp mục đích kết nối khách hàng với thợ. Ghi ngắn vấn đề như khách khó tìm thợ phù hợp và theo dõi báo giá.
2. Ở mục tiêu, ghi kết quả cần kiểm chứng, ví dụ «theo dõi vòng đời yêu cầu đến khi tạo đơn». Dẫn nguồn cho «ngày càng phổ biến» hoặc bỏ cụm này.

### N04 · Tr. 7–9 · §1.2.1–1.2.2, đoạn «ba nhóm chức năng chính» và yêu cầu cốt lõi

1. Sau câu «ba nhóm chức năng chính», giữ Khách hàng, Thợ và Quản trị viên. Chuyển «End user» xuống một câu riêng về quyền tra cứu khi chưa đăng nhập.
2. Bỏ phần liệt kê chức năng đang có y nguyên trong Bảng 1.1 và dẫn bảng.

### N05 · Tr. 10–11 · §1.3–1.4, mục tiêu chất lượng và các bên liên quan

Thêm một câu liên kết kỳ vọng với mục tiêu, ví dụ «Khách hàng cần thấy báo giá mới kịp thời, nên hệ thống ưu tiên thời gian phản hồi». Đưa các con số kiểm thử và thước đo về §10.2.

### N06 · Tr. 12–14 · §2.1–2.2, mở đầu công nghệ và nguồn lực

1. Thay «chốt cố định» bằng «nhóm lựa chọn». Thay câu công nghệ «phù hợp nhất» bằng lý do cụ thể, ví dụ «NestJS hỗ trợ tổ chức các chức năng backend theo module».
2. Rút đoạn nguồn lực về các yếu tố có tác động như thời gian học phần và giới hạn tài nguyên VPS.

### N07 · Tr. 15–17 · §2.3.1–2.3.2, «Mọi truy cập», «đều sử dụng kênh mã hóa TLS»

1. Sửa cụm «Mọi truy cập» thành phạm vi tại Nginx. Ghi cổng 80 phục vụ chuyển hướng và ACME, còn 443 phục vụ HTTPS.
2. Với kết nối tới hạ tầng cloud, ghi cấu hình TLS hoặc phạm vi đã kiểm chứng. Các tích hợp thiếu log ghi mức «có triển khai tích hợp».

### N08 · Tr. 18–19 · §3.1–3.2, phạm vi và ngữ cảnh

Ở §3.1, một câu nêu việc HandyGo quản lý từ yêu cầu đến giao dịch. Ở §3.2, một câu giới thiệu ba vai trò và khách chưa đăng nhập. Chuyển danh sách đối tác và đường đi sang Hình 3.1.

### N09 · Tr. 20–22 · §4.1–4.2, định hướng SOA và chiến lược giao tiếp/dữ liệu

1. Giữ lý do tách service theo miền như Order quản lý vòng đời đơn, Wallet quản lý số dư. Thêm hệ quả là phải phối hợp trạng thái hoặc xử lý lỗi liên dịch vụ.
2. Dẫn §5.2 cho danh sách service, §9.2 cho lý do chọn từng phương án.

### N10 · Tr. 23–24 · §4.3.1–4.3.3, giao tiếp thời gian thực, AI và triển khai

1. Rút §4.3.1 thành lý do chọn SSE cho báo giá và Socket.IO cho chat. Rút §4.3.2 thành ba tác vụ AI.
2. §4.3.3 chỉ giữ quyết định triển khai trên nhiều VPS. Dẫn §8.2 cho tham số giao tiếp và §7.1 cho sơ đồ hạ tầng.

### N11 · Tr. 25–34 · §5.1–5.3, đoạn giới thiệu kiến trúc và mô tả thành phần Auth

1. Trước Hình 5.1, giải thích ba nhóm đọc hình là ứng dụng, backend và nền tảng ngoài. Bỏ phần văn bản kể lại từng ô nếu đã có trong hình.
2. Đổi tiêu đề chung «Cấu trúc dịch vụ» thành «Cấu trúc Auth Service» nếu mục 5.3 chỉ phân rã Auth.

### N12 · Tr. 34–42 · §5.4, phần hợp đồng liên dịch vụ

1. Thêm một câu dẫn bảng như «Tác vụ cần phản hồi ngay dùng HTTP. Các thay đổi trạng thái được phát qua RabbitMQ».
2. Giữ tên event quyết định luồng trong bảng. Chuyển danh sách route và trường dữ liệu sang Chương 6 hoặc tài liệu API.

### N13 · Tr. 44–49 · §5.5.1–5.5.2, đoạn «không truy vấn trực tiếp dữ liệu»

1. Sửa câu «không truy vấn trực tiếp dữ liệu» thành «Mỗi dịch vụ sở hữu schema riêng trên cùng PostgreSQL. Order đọc giá Catalog là một ngoại lệ».
2. Giải thích UUID tham chiếu bằng một ví dụ `service_id` thay cho việc lặp danh sách trường.

### N14 · Tr. 50–58 · §5.5.3–5.5.5, outbox, ledger và nhất quán

1. Chọn một ví dụ outbox của Order, một ví dụ xử lý lặp và một ví dụ ledger. Chuyển mô tả chi tiết hoàn tiền hoặc retry sang §6.6.
2. Xóa dòng ghi chú «cho người duyệt» và trỏ đến bảng ở §5.5.4 khi cần tên bảng.

### N15 · Tr. 59 · Mở đầu Chương 6, «Đặt UML Sequence Diagram…»

Xóa đoạn chỉ dẫn «Đặt UML Sequence Diagram…». Thay bằng một câu giới thiệu, ví dụ «Chương này mô tả các luồng từ đăng ký đến tạo đơn, thanh toán và chat».

### N16 · Tr. 59–60 · §6.1, đoạn «Mô tả các luồng trong ảnh» và «Nhánh lỗi cơ bản»

1. Bỏ phần văn bản đang kể lại từng mũi tên Auth. Giữ điều kiện thành công và các lỗi khó thấy trong hình.
2. Sửa nhánh đăng nhập thành «Sau năm lần sai, hệ thống khóa đăng nhập trong 15 phút. Yêu cầu tiếp theo trong thời gian khóa trả 429».

### N17 · Tr. 60–61 · §6.2, quanh hai hình KYC và đăng ký dịch vụ

Thêm câu giữa hai hình, ví dụ «KYC xác minh danh tính thợ. Sau đó, thợ đăng ký nhóm dịch vụ muốn cung cấp để Admin xét duyệt». Ghi rõ hai lần duyệt có mục đích khác nhau.

### N18 · Tr. 61–63 · §6.3–6.4, phần dẫn trước hình Catalog và Matching

1. Ở §6.3, nêu từ khóa/bộ lọc và kết quả phân trang. Giải thích lỗi cache thì đọc PostgreSQL bằng một câu.
2. Ở §6.4, thêm «Matching chạy khi yêu cầu được công bố. Dịch vụ lưu tối đa 20 kết quả và trả tối đa 5».

### N19 · Tr. 63–75 · §6.5, đoạn chuyển từ sơ đồ sang các bảng trạng thái

Ngay trước bốn bảng trạng thái, thêm câu «Thợ gửi báo giá, khách gửi đề xuất đặt thợ, thợ chấp nhận đề xuất hợp lệ và hệ thống tạo đơn». Giữ bảng để tra điều kiện chuyển thay cho việc diễn giải từng event nhiều lần.

### N20 · Tr. 76–80 · §6.6, «Phạm vi và trạng thái», Point, Cash và «Chính sách hoàn tiền»

1. Tách thành ba đoạn Cash, Point và hoàn tiền. Ở mỗi đoạn, giữ ai thực hiện, khi nào ghi nhận và kết quả trả về.
2. Chuyển giải thích dài về nguồn quỹ hoàn Cash và các lần chạy test thành ghi chú có nguồn.

### N21 · Tr. 80–82 · §6.7, đoạn trước hai hình chat

1. Rút đoạn trước hai hình còn hai ý. Nêu điều kiện mở hội thoại từ báo giá hợp lệ và giới hạn gửi/đọc theo thành viên.
2. Dùng hình gửi tin để giải thích gửi lại cùng ID, ACK và tải bù sau khi kết nối lại.

### N22 · Tr. 83–89 · §7.1–7.2, mở đầu triển khai, môi trường và bảo mật

1. Đưa danh sách phân bổ dịch vụ về bảng «Nút triển khai». Trong đoạn chữ, chỉ tả hai đường qua Gateway và qua Message.
2. Nối dòng `pids_limit` với dấu đóng ngoặc rồi bỏ gạch đầu dòng thừa.

### N23 · Tr. 90–91 · §7.3, đoạn trước hình CI/CD

1. Trước hình CI/CD, giữ điều kiện phát hành và duyệt migration. Bỏ đoạn liệt kê VPS4 → VPS3 → VPS2 → VPS1 nếu hình đã thể hiện.
2. Thêm một câu về khi nào rollback và khi nào chuyển recovery.

### N24 · Tr. 85 và 92 · §7.1 và §7.4, đoạn `Standard_B2pts_v2` và «Chi phí và giới hạn»

1. Xác nhận SKU/CPU từng VPS và digest trước khi chốt. Văn bản đang ghi ARM64 trong khi image và preflight hiện dùng amd64. [Workflow build](../.github/workflows/backend-production.yml#L103) · [Kiểm tra host](../backend/deploy/production/host.py#L792)
2. Để thông số CPU/RAM/đĩa ở §7.1. §7.4 chỉ giữ giới hạn quan sát được, mức dùng tài nguyên và chi phí có nguồn.

### N25 · Tr. 94–97 · §8.1–8.2, xác thực/phân quyền và giao tiếp

Ở §8.1, giữ một ví dụ cho mỗi loại quyền, chẳng hạn chủ hội thoại và Admin duyệt hoàn tiền. Ở §8.2, trình bày mục đích và cách xử lý lỗi của bốn cơ chế. Dẫn §5.4 cho cặp dịch vụ và Chương 6 cho trình tự.

### N26 · Tr. 98–102 · §8.3, đoạn «Dữ liệu phân tán và trạng thái vận hành»

1. Ở §8.3, bỏ đoạn giải thích lại outbox/inbox/ledger nếu đã dẫn §5.5.
2. Thay «sáu service … hoạt động tốt» bằng «Registry đặt phạm vi kiểm tra health-only cho sáu dịch vụ». Nếu nhóm có kết quả kiểm thử nghiệp vụ trên Production, thêm ngày, digest và luồng đã chạy. [Registry](../backend/deploy/production/services.json#L73)

### N27 · Tr. 102–108 · §9.1–9.2, đoạn giới thiệu ADR và lý do lựa chọn

Rút phần dẫn ADR còn một câu giải thích người đọc tra quyết định ở đâu. Trong phần lý do, thay «phản hồi mượt mà» bằng một tiêu chí cụ thể như nhu cầu nhận sự kiện bất đồng bộ hoặc công vận hành trong thời hạn đồ án.

### N28 · Tr. 109 · §10.1, đoạn trước cây chất lượng

Bỏ đoạn liệt kê lại năm ưu tiên ngay trước cây chất lượng. Thêm một câu hướng dẫn tra mã QS, ví dụ «Nhánh bảo mật được kiểm tra ở QS-5».

### N29 · Tr. 110–113 · §10.2, QS-1–QS-5

1. Viết cùng một mẫu cho cả năm kịch bản, gồm kích thích, phản hồi mong đợi và thước đo.
2. Ví dụ QS-1 nêu dịch vụ chậm, phản hồi timeout hoặc dùng giá dự phòng, rồi giới hạn thời gian chờ. Chuyển số đo xuống cột kết quả kèm nguồn.

### N30 · Tr. 114 · §11.1–11.2, «Cần có» và «Phụ trách soạn»

1. Xóa «Cần có», «Minh chứng / đầu ra» và «Phụ trách soạn» sau khi viết nội dung.
2. Ở 11.1, thêm rủi ro, tác động, cách giảm và người theo dõi. Ví dụ probe chỉ kiểm tra sức khỏe có thể bỏ sót lỗi nghiệp vụ.
3. Ở 11.2, thêm việc cần trả nợ và mức ưu tiên. Ví dụ Order đọc giá Catalog trực tiếp, hướng xử lý là dùng hợp đồng API.

### N31 · Tr. 114–115 · Chương 12, đoạn dẫn và hai tiểu mục thuật ngữ

Rút lời dẫn thuật ngữ còn một câu. Dùng cùng các tên «điểm (Point)», «vòng báo giá» và «ghép thợ» ở Chương 4–10. Giữ tên event và tên endpoint theo mã.

### N32 · Tr. 117 · Sau Chương 12, «Tài liệu tham khảo»

1. Điền nguồn cho arc42/C4 nếu đã dùng, mã nguồn, quyết định sandbox và các kết quả kiểm thử được trích. Gắn từng nguồn vào đoạn hoặc ô bảng tương ứng.
2. Nếu mẫu học phần cho phép, thêm một đoạn tổng kết trả lời mục tiêu nào đạt, bằng chứng nào có và phần nào còn giới hạn.
