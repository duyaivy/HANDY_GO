# Kịch bản test & quay video demo backup (Full Flow Khách hàng)

Tài liệu này mô tả kịch bản kiểm thử và quay video demo backup cho luồng **full flow khách hàng** (thể hiện **State Machine** và **Event-Driven** kèm log server), bao gồm: **Đặt hàng → Nhắn tin → Hoàn thiện đơn hàng → Đánh giá → Khiếu nại**.

---

## Plan thực hiện (Tóm tắt 3 bước)

1. **Bước 1 — Chuẩn bị môi trường local:**
   - Chạy backend local (Docker Compose) + chuẩn bị sẵn 1 tài khoản **Customer** (có số dư ví/điểm nếu thanh toán bằng ví/điểm) và 1 tài khoản **Worker** (đã KYC & duyệt dịch vụ).
   - Mở **2 máy ảo Android** đặt cạnh nhau ở nửa trái màn hình (Customer & Worker).
   - Mở **1 cửa sổ Terminal** ở nửa phải màn hình, tail log các service chính (`order-service`, `bidding-service`, `matching-service`, `message-service`, `payment-service`, `tracking-service`, `user-trust-service`).
2. **Bước 2 — Quay màn hình & chạy đủ 5 phần:**
   - Dùng **OBS / quay màn hình Desktop** thu trọn **cả 2 máy ảo + Terminal log server**.
   - Thực hiện (bằng tay hoặc Maestro trong `mobile/.maestro-local/`) lần lượt 5 phần bên dưới: **Đặt hàng → Nhắn tin → Hoàn thiện đơn hàng → Đánh giá → Khiếu nại**, chỉ rõ các dòng chuyển trạng thái (`fromStatus → toStatus`) và event RabbitMQ (`eventType`) trên log server.
3. **Bước 3 — Chốt hạ chứng minh Event-Driven:**
   - Cuối video, gọi **`GET /tracking/orders/:id/timeline`** (hoặc xem timeline trên app/API) để hiển thị toàn bộ chuỗi sự kiện đã được `tracking-service` gom đủ từ đầu đến cuối, rồi dừng quay và lưu file backup.

---

## 0. Chuẩn bị trước khi bấm quay

### Bố cục màn hình đề xuất
1. **Bên trái / chính:** App Mobile Customer & App Mobile Worker (2 emulator hoặc thiết bị song song).
2. **Bên phải:** Terminal xem **log server** (khuyến nghị lọc/gộp log các service: `order-service`, `bidding-service`, `matching-service`, `message-service`, `payment-service`, `tracking-service`, `user-trust-service`) để chỉ rõ các dòng chuyển trạng thái và `eventType` RabbitMQ.
3. **Dữ liệu chuẩn bị sẵn:**
   - 1 tài khoản **Customer** (đã đăng nhập, có số dư ví/điểm nếu test thanh toán bằng ví/điểm).
   - 1 tài khoản **Worker** (đã KYC & duyệt dịch vụ tương ứng).
   - *(Tuỳ chọn)* 1 tài khoản **Admin** (Web Admin) nếu quay thêm bước duyệt/giải quyết khiếu nại.

---

## Phần 1: Khách hàng đặt hàng (Request → Matching/Bidding → Proposal → Order)

| Bước | Thao tác (Customer / Worker) | State Machine (Chuyển trạng thái) | Event-Driven / Log server cần chỉ | Kết quả mong đợi |
|---|---|---|---|---|
| **1.1** | **Customer** tạo yêu cầu dịch vụ (nhập dịch vụ, mô tả, địa chỉ, lịch hẹn, ảnh nếu có) | `ServiceRequest`: `null → draft` | `order-service` ghi DB & phát **`service_request.created`** → `tracking-service` ghi timeline | Tạo request thành công, hiển thị ở trạng thái nháp |
| **1.2** | **Customer** bấm đăng/công bố yêu cầu (`POST /service-requests/:id/publish`) | `ServiceRequest`: `draft → open_for_bidding`<br>`BiddingRound`: `pending → open`<br>`MatchingRun`: `pending → processing → completed` | `order-service` phát **`service_request.published`** → **song song**:<br>• `bidding-service` mở round (`bidding.round.opened`)<br>• `matching-service` chạy AI gợi ý (`matching.started` → `matching.completed`)<br>• `tracking-service` log timeline | Hiển thị danh sách thợ gợi ý (Matching) và mở nhận báo giá |
| **1.3** | **Worker** xem yêu cầu và gửi báo giá (`POST /requests/:id/bids`) | `Bid`: `active` | `bidding-service` phát **`bid.submitted`** → `tracking-service` & Gateway/Notification đẩy realtime | UI Customer cập nhật báo giá mới |
| **1.4** | **Customer** chọn thợ (từ Bid hoặc Matching) và gửi **Booking Proposal** (`POST /booking-proposals`) | `BookingProposal` (v1): `proposed` | `order-service` phát **`booking_proposal.created`** → `tracking-service` & `notification-service` | Worker nhận được đề xuất đặt lịch với giá/phạm vi/lịch cụ thể |
| **1.5** | *(Tuỳ chọn chứng minh State Machine)* **Worker** bấm yêu cầu chỉnh sửa → **Customer** gửi Proposal v2 | `BookingProposal` v1: `proposed → changes_requested`<br>v2: `proposed` (`revision_no = 2`) | `booking_proposal.changes_requested` → `booking_proposal.created` | Chưa có bản ghi `Order`; không thể accept lại v1 |
| **1.6** | **Worker** bấm **Chấp nhận Proposal** (`POST /booking-proposals/:id/accept`) | **Trong 1 PostgreSQL transaction:**<br>• `BookingProposal`: `proposed → finalized`<br>• `ServiceRequest`: `open_for_bidding → converted_to_order`<br>• `Order`: `null → created`<br>• `BiddingRound`: `open → finalized`, `Bid`: `active → selected` | `order-service` ghi Outbox & phát đồng thời:<br>• **`booking_proposal.finalized`**<br>• **`service_request.converted_to_order`**<br>• **`order.created`**<br>→ `bidding-service` chốt round/bid thắng, `tracking-service` liên kết `order_id` | Tạo **duy nhất 1 Order**, trả về `orderId`, chuyển màn hình sang chi tiết đơn hàng |

---

## Phần 2: Nhắn tin (Customer ↔ Worker)

| Bước | Thao tác | Kiểm chứng nghiệp vụ & State | Log server cần chỉ | Kết quả mong đợi |
|---|---|---|---|---|
| **2.1** | **Customer** mở chat từ màn hình báo giá/đơn hàng (`POST /api/v1/conversations`) | Không thay đổi trạng thái `Bid`, `BookingProposal` hay `Order` | `message-service` log tạo/lấy conversation gắn với `bid` | Mở phòng chat giữa Customer và Worker |
| **2.2** | **Customer** gửi tin nhắn văn bản (hỏi thêm tình trạng/giá) → **Worker** nhận & trả lời lại | Conversation cập nhật tin nhắn mới nhất & unread count | `message-service` xử lý gửi/nhận tin nhắn, kiểm tra log không phát sinh event tạo Order | Tin nhắn hiển thị 2 chiều đúng thứ tự, đúng người gửi |
| **2.3** | **Customer** đọc tin nhắn mới từ Worker (`PATCH /api/v1/conversations/:id/read`) | Trạng thái đã đọc (`read`) được cập nhật | `message-service` log cập nhật trạng thái đã đọc | Badge chưa đọc (unread) về `0` |

---

## Phần 3: Hoàn thiện đơn hàng (Thực hiện → Nghiệm thu → Thanh toán → Hoàn tất)

| Bước | Thao tác (Worker / Customer) | State Machine (`Order`) | Event-Driven / Log server cần chỉ | Kết quả mong đợi |
|---|---|---|---|---|
| **3.1** | **Worker** xác nhận sẵn sàng (`POST /orders/:id/confirm-readiness`) | `created → confirmed` | `order-service` phát **`order.status.changed`** (`created → confirmed`) | Đơn chuyển sang đã xác nhận |
| **3.2** | **Worker** đến nơi & bấm bắt đầu làm (`POST /orders/:id/start`) | `confirmed → in_progress` | `order-service` phát **`order.status.changed`** (`confirmed → in_progress`) | Đơn ở trạng thái đang thực hiện |
| **3.3** | *(Tuỳ chọn)* **Worker** upload ảnh/bằng chứng công việc (`POST /orders/:id/evidence`) | Giữ nguyên `in_progress` | Log lưu proof-of-work trên `order-service` | Hiển thị ảnh bằng chứng trong chi tiết đơn |
| **3.4** | **Worker** bấm hoàn thành công việc (`POST /orders/:id/finish`) | `in_progress → awaiting_customer_confirmation` | `order-service` phát **`order.status.changed`** (`in_progress → awaiting_customer_confirmation`) | Customer thấy nút thanh toán / xác nhận hoàn thành |
| **3.5** | *(Guard check - Tuỳ chọn)* **Customer** thử bấm xác nhận hoàn thành khi **chưa thanh toán** | Giữ nguyên `awaiting_customer_confirmation` | `order-service` trả lỗi `409 Conflict` (*"Đơn hàng chưa được thanh toán, không thể xác nhận hoàn thành"*) | Chặn hoàn tất khi chưa thanh toán |
| **3.6** | **Customer** thực hiện thanh toán đơn hàng (`POST /payments` + thanh toán ví/điểm hoặc xác nhận tiền mặt) | `Order.paymentState`: `unpaid → paid` | `payment-service` phát **`payment.succeeded`** / **`payment.completed`** → `order-service` consumer cập nhật `paymentState = paid` | Đơn hàng ghi nhận đã thanh toán |
| **3.7** | **Customer** bấm **Xác nhận hoàn thành** (`POST /orders/:id/confirm-completion`) | `awaiting_customer_confirmation → completed` | `order-service` phát:<br>• **`order.status.changed`** (`awaiting_customer_confirmation → completed`)<br>• **`order.completed`**<br>→ `tracking-service`, `notification-service`, `payment-service` nhận xử lý hậu kỳ | Đơn chuyển sang `completed`, mở khóa nút **Đánh giá** và **Khiếu nại** |

---

## Phần 4: Đánh giá (Review sau hoàn thành)

| Bước | Thao tác (Customer) | Điều kiện & State | Log server cần chỉ | Kết quả mong đợi |
|---|---|---|---|---|
| **4.1** | Tại đơn `completed`, **Customer** mở mục Đánh giá, chọn số sao (1–5), nhập nhận xét (kèm ảnh/video nếu có) và gửi (`POST /orders/:orderId/reviews`) | `Order.status === completed`; mỗi đơn tạo review hợp lệ cho Worker | `user-trust-service` log tạo review, chạy phân tích sentiment/kiểm duyệt (nếu bật) và cập nhật thống kê uy tín Worker | Hiển thị đánh giá vừa tạo ở chi tiết đơn (`GET /orders/:orderId/review`) và hồ sơ Worker (`GET /workers/:id/reviews`) |
| **4.2** | *(Tuỳ chọn)* **Customer** sửa lại đánh giá (`PATCH /orders/:orderId/reviews`) | Cập nhật bản ghi review hiện có | `user-trust-service` log cập nhật review & tính lại điểm trung bình | Nội dung & điểm đánh giá cập nhật chính xác |

---

## Phần 5: Khiếu nại (Dispute & Xử lý)

| Bước | Thao tác (Customer / Admin) | State Machine (`Order`) | Event-Driven / Log server cần chỉ | Kết quả mong đợi |
|---|---|---|---|---|
| **5.1** | Tại đơn `completed` (chưa bị hoàn tiền toàn bộ / chưa settled), **Customer** bấm **Khiếu nại**, chọn danh mục, nhập lý do + đính kèm bằng chứng (`POST /orders/:id/dispute`) | `completed → disputed`<br>(lưu `disputePreviousStatus = 'completed'`, `disputedAt`, `disputeReason`) | `order-service` ghi `statusHistory` & phát:<br>• **`order.disputed`**<br>• **`order.status.changed`** (`completed → disputed`)<br>→ `tracking-service` & `notification-service` ghi nhận | Đơn chuyển sang trạng thái **Đang khiếu nại (`disputed`)**, hiển thị lý do & bằng chứng |
| **5.2** | *(Mở rộng nếu có Admin trên Web)* **Admin** xem danh sách khiếu nại, chọn hướng xử lý (`refund` hoặc giữ nguyên) | `disputed` → xử lý hoàn tiền / `resolved` | `order-service` phát **`order.dispute.decision.recorded`** → `payment-service` xử lý hoàn tiền (`payment.dispute.refund.completed`) → **`order.dispute.resolved`** | Trạng thái khiếu nại được đóng đúng theo quyết định của Admin |

---

## Checklist kiểm tra nhanh trước khi quay

- [ ] **Timeline Tracking:** Cuối video, gọi `GET /tracking/requests/:id/timeline` hoặc `GET /tracking/orders/:id/timeline` để hiển thị toàn bộ chuỗi sự kiện đã được gom đúng thứ tự.
- [ ] **Log server:** Đảm bảo log hiển thị rõ `eventType`, `orderId` / `serviceRequestId`, và trạng thái `fromStatus → toStatus` để người xem đối chiếu ngay với thao tác trên app.
- [ ] **Thời hạn Proposal:** Đặt `expiresAt` của Request/Proposal đủ dài khi test để tránh bị lỗi hết hạn giữa lúc quay.
