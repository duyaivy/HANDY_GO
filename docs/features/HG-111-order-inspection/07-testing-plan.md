# HG-111 — Kế hoạch kiểm thử

Kết quả đã chạy nằm ở [tracker](09-progress-tracker.md). Dùng Vitest backend và Web, Jest Mobile. Ưu tiên test bên cạnh source và suite PostgreSQL/Compose có sẵn. Chạy TDD với test fail đúng lý do rồi pass. Kiểm thử outage/ledger cần service thật hoặc harness tích hợp chạy đúng handler và database riêng. Mock-only không đủ cho nghiệm thu tiền.

| TC | Dữ liệu/thao tác | Bằng chứng cần thấy | Task |
| --- | --- | --- | --- |
| 01 | Biên bản giữ giá, khách duyệt | Start thành công, giá gốc giữ nguyên | T05, T11 |
| 02 | Duyệt thêm 40.000, debit thành công | Đúng Extra Cost paid, sau đó mới start | T05, T11 |
| 03 | Debit phụ phí thất bại | Start bị từ chối, retry theo BD-05 | T05, T11 |
| 04 | Thu 300.000, fee 30.000, từ chối hợp lệ | Hoàn 270.000, entitlement 30.000 | T07–T08, T11 |
| 05 | Thu 300.000, fee 50.000 | Hoàn 250.000, entitlement 50.000 | T07–T08, T11 |
| 06 | Thu 300.000, fee 70.000 | Hoàn 230.000, entitlement 70.000 | T07–T08, T11 |
| 07 | Thay phí sau accept | Order, ack, refund giữ snapshot cũ | T03, T11 |
| 08 | Bid thấp hơn sàn | Submit/revise, proposal và accept từ chối | T02–T03 |
| 09 | Bid đúng phí, base floor không cao hơn | Cho bid/accept, case refund bằng 0 hợp lệ | T02–T03, T07 |
| 10 | Khách hủy trước khi có kiểm tra hợp lệ | Hoàn phần còn đủ điều kiện, worker credit 0 | T06–T08, T11 |
| 11 | Admin xác định lỗi thợ trước sửa | Hủy, refund hợp lệ toàn phần, entitlement 0 | T06–T08, T11 |
| 12 | Gọi start thẳng khi chưa duyệt | 409 và order vẫn confirmed | T04–T05 |
| 13 | Mô tả rỗng, thiếu ảnh hoặc thiếu lý do khi tăng | 400, không ghi evidence/extra cost dở dang | T04 |
| 14 | Người ngoài hoặc sai worker nộp | 403, không ghi dữ liệu | T04 |
| 15 | Người ngoài hoặc sai customer duyệt | 403, không event | T05 |
| 16 | Gửi lại cùng quyết định | Trả kết quả cũ, một side effect | T05 |
| 17 | Hai quyết định khác nhau đồng thời | Một kết quả hợp lệ, còn lại conflict | T05, T11 |
| 18 | Legacy postpaid và upfront có snapshot null | Luồng cũ đi tiếp, không surcharge/ack mới | T03, T12 |
| 19 | Admin tăng phí giữa bidding/accept | Kiểm lại sàn hiện tại, không chốt giá thấp | T02–T03 |
| 20 | Gọi open/debit khi thiếu ack hoặc terms stale | Từ chối trước debit, Wallet không thay đổi | T03, T11 |
| 21 | Phát lại refund/retry inbox | Một Refund và một transfer refund | T07–T08, T11 |
| 22 | Phát lại settlement | Một transfer worker, claim nhất quán | T08, T11 |
| 23 | Payment down sau Order commit/outbox | Khi khôi phục xử lý intent một lần và ghi bằng chứng | T11 |
| 24 | Wallet down trong lúc refund/settlement | Giữ pending, chạy lại theo operation ID | T08, T11 |
| 25 | Notification down hoặc retry/DLQ | Core hoàn tất, thông báo được xử lý hoặc replay có chứng cứ | T10–T11 |
| 26 | Success/failure lệch thứ tự, cancel đến trước order.created | Paid/terminal giữ nguyên, defer/retry đúng tiền đề | T03, T05, T07, T11 |
| 27 | Refund khác và settlement đồng thời | Cùng reservation/lock, tổng không vượt escrow | T07–T08, T11 |
| 28 | Đọc Order, Payment và Wallet theo ID | Khớp breakdown, bút toán và transfer IDs | T08, T11 |
| 29 | Escrow thấp hơn fee hoặc fee bằng 0 | Needs review khi thiếu nguồn, fee 0 không giải ngân | T07–T08, T11 |
| 30 | Hoàn thành sửa thường | Không thu fee riêng, commission luồng cũ giữ nguyên | T08, T12 |
| 31 | Refund đã commit nhưng ACK mất hoặc settlement lỗi | Đối soát transfer rồi xử lý đúng bước còn lại | T08, T11 |
| 32 | Đã thu phụ phí, hoàn trước hoặc có late debit | Không cộng/trừ hai lần, chờ/compensate đúng nghiệp vụ | T07–T08, T11 |

TC04–06 kiểm giá trị worker thực nhận theo commission đã được duyệt. Ghi rõ test fixture, phí, rate, gross, refund và net để tránh ngụ ý 0% là quyết định đã phê duyệt.

## Hồi quy bắt buộc

Tạo yêu cầu/đơn, bid/revise/recommendation, accept, checkout upfront và cash legacy, Extra Cost thường, work evidence, rework, nghiệm thu, hủy, refund, payout settlement, Dispute, Notification, Tracking và Mobile. Thử payload v1, field thiếu/null, fee 0, app/backend lệch phiên bản và dịch vụ chưa bật.

- Backend từ `backend/`: `pnpm run test`, `pnpm run lint`, `pnpm run typecheck`, `pnpm run test:integration:payment` theo env CI disposable.
- Mobile từ `mobile/`: `pnpm run test --runInBand --watchAll=false` và `pnpm run lint`. Web từ `frontend/`: `npm test` và `npm run lint`.
- Dùng tập lệnh e2e/order-bidding và Compose Tracking theo workflow CI khi môi trường sẵn sàng. Không xoá volume ngoài project test disposable.
- Mỗi lần chạy lưu đối tượng test, command, SHA, môi trường, pass/fail/skip, nguyên nhân, đường dẫn bằng chứng đã ẩn thông tin nhạy cảm. Ghi timeout, skip và test chưa chạy rõ ràng. [CI](../../../.github/workflows/pr-ci.yml) · [Payment integration](../../../backend/apps/payment-service/test/integration/hg99-upfront-escrow-e2e.int-spec.ts) · [Order concurrency](../../../backend/apps/order-service/test/order-concurrency.spec.ts)

## Bổ sung do BD-02 duyệt 2026-12-24

- T04: lưu deadline server đúng 30 phút, retry không đổi deadline; ảnh inspection không phải evidence finish.
- T05–T06/T11: quyết định và worker timeout cạnh tranh cùng khóa; timeout không chạy trước deadline, không chạy lại sau phản hồi/chờ phụ phí/dispute; khởi động lại worker vẫn xử lý đủ, chỉ một disposition/outbox. Khách được mở dispute sau timeout.
- T07–T08/T11: kiểm thử refund đúng snapshot, không thu lại phí, giải ngân/khôi phục theo BD-01/06.
- T09–T10: điều khoản trước checkout, thông báo report, nhắc lúc còn 5 phút; notification fail không ảnh hưởng deadline.

- BD-04/05 (T05–T07): A không hợp lệ khi report tăng giá; B chỉ khoản liên kết, deadline chỉ chặn quyết định đầu tiên; replay cùng lựa chọn giữ ID. Sau B, pending/failure/bất định chặn start; callback sai attempt/amount/participants không thay paid. C và chuyển B→C sau chưa thu/failed xác minh ở T06–T07, không mở C trước dedicated disposition.

## T11 thực thi 2026-12-24

Xem [matrix bằng chứng TC01–TC32](12-integration-evidence.md) để đối chiếu native PostgreSQL/HTTP, CI RabbitMQ và các điều kiện chưa xác minh. Không thay thế bằng chứng full stack bằng unit/mock.
