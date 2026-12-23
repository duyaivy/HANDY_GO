# HG-111 — Yêu cầu nghiệp vụ

## Yêu cầu do chủ feature xác lập

| ID | Yêu cầu |
| --- | --- |
| BR-01 | Admin có quyền được cấu hình phí kiểm tra theo dịch vụ. Backend từ chối phí âm, phần lẻ và số tiền không hợp lệ theo cách biểu diễn VND của dự án. Phí hiển thị qua API liên quan. |
| BR-02 | Phí nằm trong báo giá. Worker không thể báo giá thấp hơn phí áp dụng. Backend kiểm tra cả báo giá và lúc chốt Order, gồm đường recommendation. |
| BR-03 | Order chốt `inspectionFeeSnapshot` bất biến lúc finalize. Thay đổi phí của Catalog sau đó không ảnh hưởng đơn, checkout, hoàn tiền hay giải ngân. Khách chủ động xác nhận đúng số tiền snapshot và chính sách hoàn trước checkout. Nếu thông tin khác với phần khách đã đọc, yêu cầu tải lại. |
| BR-04 | Thợ được giao nộp báo cáo sau khi tới nơi, gồm tình trạng thực tế, ảnh, đề xuất giữ giá hoặc tăng giá và lý do khi tăng giá. Báo cáo nộp thành công chưa tự tạo quyền hưởng phí. |
| BR-05 | Khách có thể giữ giá gốc, duyệt và trả phụ phí, hoặc từ chối sửa. Chỉ thợ được giao có thể bắt đầu sửa sau biên bản, khách duyệt giá và Payment xác nhận khoản phải thu. Dùng Extra Cost hiện có để thu phụ phí. |
| BR-06 | Nếu khách từ chối sửa sau một lần kiểm tra hợp lệ, kết thúc đơn, hoàn số đủ điều kiện sau khi giữ lại phí snapshot và giải ngân đúng entitlement theo chính sách đã duyệt. Ví dụ 300.000 đã thu, phí 50.000, không có bút toán khác: hoàn 250.000 và giữ 50.000 cho kiểm tra. Các số 30.000, 50.000, 70.000 chỉ là ví dụ/test fixture. |
| BR-07 | Hủy trước khi có lần kiểm tra hợp lệ hoặc lỗi thợ được xác định trước sửa thì không trả phí. Chính sách mong muốn là hoàn toàn bộ số đủ điều kiện. Dùng Dispute để xử lý phản đối biên bản, ảnh hoặc hành vi. |
| BR-08 | Thông báo khi nộp biên bản, duyệt giữ giá, cần duyệt/trả phụ phí, từ chối sửa, và hoàn tiền hoặc giải ngân hoàn tất. Lỗi thông báo được xử lý độc lập. |
| BR-09 | Mobile có luồng xem phí/chính sách, xác nhận, xem báo cáo/ảnh, quyết định, trả phụ phí và theo dõi hoàn tiền. Thợ xem phí, nộp ảnh/biên bản, xem quyết định và trạng thái bắt đầu sửa. Admin dùng quản lý dịch vụ và đơn hiện có. |
| BR-10 | Đơn legacy tiếp tục như trước, kể cả đang thực hiện và không có báo cáo. Không suy phí lịch sử từ Catalog hiện tại. |

## Ràng buộc kỹ thuật

- Giữ SOA, Database-per-Service, REST, RabbitMQ và xử lý bất đồng bộ. Service chỉ đọc/ghi database do mình sở hữu.
- Tái sử dụng Evidence, Extra Cost, Dispute, Notification, Wallet ledger, Outbox, retry và reconciliation. Không thêm microservice, shared database, hạ tầng hoặc dependency tùy ý.
- Phân quyền role và ownership tại backend. Mọi kiểm tra tiền dùng dữ liệu backend, xác minh thành công của payment, refund, settlement và ledger.
- Dùng transaction/claim/idempotency cho quyết định đồng thời, event trùng hoặc lệch thứ tự. Có mã giao dịch, trạng thái và khả năng đối soát khi gián đoạn giữa các bước.
- Migration additive, giữ dữ liệu cũ, có thứ tự rollout và rollback. Giữ thay đổi ngoài phạm vi, Conventional Commits, không tự push, merge, chạy migration production hay deploy production.

## Tiêu chí nghiệm thu

- Admin cấu hình được phí. Khách thấy và xác nhận đúng phiên bản chính sách trước khi trừ Point. Sàn báo giá được kiểm tra tại mọi đường chốt Order. Snapshot giữ nguyên sau khi đổi Catalog.
- Thợ bị chặn khi thiếu báo cáo, chưa được duyệt hoặc phụ phí chưa thanh toán. Đơn sửa thành công không bị thu phí riêng.
- Từ chối hợp lệ trả đúng phí và phần hoàn, có đối soát Order–Payment–Wallet. Hủy trước kiểm tra hợp lệ và lỗi thợ không tạo credit phí. Legacy hoạt động như trước.
- Duplicate, concurrency, out-of-order và partial failure không nhân đôi bút toán. Có bằng chứng cho TC01–TC32 và hồi quy, không còn P1 hoặc P2 chặn.
- Chỉ công bố eventual consistency cho các tình huống có cơ chế phục hồi và test xác nhận.

## Phân loại

BD-07 quy định publish là mốc áp dụng Inspection. Draft cũ publish sau kích hoạt phải dùng chính sách hiện hành của dịch vụ, kiểm lại giá và recommendation liên quan, và báo khách nếu dữ liệu giá không còn hợp lệ. Request đã publish trước kích hoạt và Order hiện có giữ workflow cũ.

BD-09 quy định phí snapshot được lấy từ lần đọc Catalog phục vụ accept và lưu bất biến trong transaction tạo Order. Checkout hiển thị tổng giá, phần phí đã bao gồm, điều khoản hoàn tiền trước kiểm tra hợp lệ và khi từ chối sửa sau kiểm tra hợp lệ, xử lý lỗi thợ và Dispute, cùng phiên bản chính sách. Xác nhận lưu customer ID, thời điểm và phiên bản của chính Order.

Yêu cầu trên do chủ feature cung cấp. Quy tắc thực thi còn mở, gồm commission, tính hợp lệ, hủy, quyết định sau tăng giá, tranh chấp và rollout, được theo dõi duy nhất tại [business decisions](03-business-decisions.md). Thiết kế và contract kỹ thuật đang được đề xuất tại [architecture](02-architecture-design.md) và [contracts](04-api-event-contracts.md).

Ngoài phạm vi: tái thiết toàn bộ state machine, service Admin riêng, thu phí Cash mới, tự động thay đổi lịch sử, refactor không liên quan. Đợt chuẩn bị hồ sơ hiện tại chỉ sửa tài liệu HG-111.
