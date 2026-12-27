# HG-111 — API và event contracts

Các đường dẫn HTTP có prefix `/api/v1`. Giữ envelope `{statusCode,message,data}` cho thành công và AppException envelope theo từng service. ID là UUID, thời gian UTC ISO 8601, các field tiền HG-111 trả về theo kiểu ghi ở từng contract. Các mã nghiệp vụ tên bên dưới là **đề xuất** trừ khi đánh dấu hiện có.

## Contract hiện có

| Method và route | Actor hay consumer | Hành vi cần giữ |
| --- | --- | --- |
| GET `/services`, `/services/:id` | Public | Xem dịch vụ, giá tham chiếu. |
| POST `/services`, PATCH `/services/:id` | Admin với catalog:create hoặc catalog:update tương ứng | T01 nhận `inspectionFee?: number` trong khoảng 0..9999999999. Omit khi tạo lưu null, omit khi sửa giữ giá. Body gửi null trả 400. Khi cập nhật và giá trị đã bị thay đổi sau lần đọc, trả 409 như giá gốc. Các read/write response của Service trả `inspectionFee: string \| null`. |
| GET `/internal/services/:id/pricing` | Order, internal secret | T01 thêm `inspectionFee: string \| null` đọc trực tiếp từ DB Catalog. Giữ kiểu number/null của giá gốc. |
| POST `/requests/:id/bids`, POST `/bids/requests/:id`, PATCH `/bids/:id` | Worker hợp lệ | Gửi/sửa báo giá. |
| POST `/requests/:id/publish` | Customer owner | T02 lưu marker `inspection-v1` khi cấu hình Order bật và phí Catalog khác null. Range draft sai hoặc không đạt sàn trả 409 `DRAFT_PRICING_STALE` cùng sàn hiện tại. Publish giữ nguyên giá draft. Tạo draft hoặc lưu lại service/description trả range tham khảo đã cập nhật theo giá hiện hành. |
| GET `/internal/service-requests/:id/bidding-eligibility` | Bidding, internal secret | Giữ `minimumBidPriceSnapshot`. T02 thêm `inspectionPolicyVersion: string \| null`, `inspectionFee: number \| null` và `minimumAllowedPrice: number \| null`. Bidding fail closed khi dữ liệu phí/sàn thiếu hoặc không khớp trên request đã bật. |
| POST `/booking-proposals`, POST `/booking-proposals/:id/accept` | Khách gửi đề xuất, thợ được chọn accept | Tạo Order dưới khóa. |
| GET `/orders/:id`, POST `/orders/:id/confirm-readiness`, POST `/orders/:id/start`, POST `/orders/:id/cancel` | Người tham gia theo hành động, Admin khi được phép | Chi tiết, sẵn sàng, bắt đầu và hủy. T03 thêm `inspectionFeeSnapshot`, `inspectionPolicyVersion` và `inspectionAcknowledgedAt` trên Order detail. |
| POST `/orders/:id/inspection-acknowledgement` | Customer owner qua Trusted Gateway | T03 nhận `{inspectionFeeSnapshot:string,policyVersion:string}`, trả `{acknowledgedAt,inspectionFeeSnapshot,policyVersion}`. Phí hoặc version lệch trả 409 `INSPECTION_TERMS_CHANGED`. Ghi identity, timestamp và version của chính Order. Cùng terms trả xác nhận đã lưu. |
| POST/GET `/orders/:id/evidence`, DELETE `/orders/:id/evidence/:evidenceId` | Người có quyền theo hành động | Evidence thi công, giữ quyền và điều kiện hiện có. |
| POST/GET `/orders/:id/extra-costs`, POST `/orders/:id/extra-costs/:extraCostId/{approve,reject,cancel}` | Thợ/khách theo quyền hiện có | Đề xuất, xem, duyệt, từ chối hoặc hủy phụ phí. |
| POST `/orders/:id/dispute`, POST `/admin/orders/:id/resolve-dispute` | Người tham gia, Admin có quyền | Dispute theo trạng thái và action được phép. |
| POST `/payments`, POST `/payments/:id/pay-with-points`, POST `/payments/:id/extra-costs/:extraCostId/pay-with-points` | Chủ đơn | Mở, trừ Point gốc và trừ Point phụ phí. `expectedAmount` hiện là đối chiếu. |
| GET `/internal/orders/:orderId/payment-eligibility`, POST `/internal/orders/:orderId/settlement-claim`, POST `/internal/orders/:orderId/settlement-release` | Payment, internal secret | Xác định giá, quyền thanh toán và settlement claim. T03 thêm snapshot, version, acknowledgement cho đơn bật Inspection. Payment đối chiếu bản sao đã chốt và trả 409 `INSPECTION_ACK_REQUIRED` nếu thiếu xác nhận hợp lệ. |
| GET `/internal/orders/:orderId/extra-costs/:extraCostId`, POST cùng prefix với `/reserve-payment` hay `/release-payment` | Payment, internal secret | Đọc và quản lý reservation attempt. |
| POST `/uploads/image` | Bearer có danh tính để nhận receipt | Upload ảnh và trả publicId, URL, receipt khi áp dụng. |
| GET `/payments/order/:orderId`, GET `/payments/:id/refunds` | Chủ đơn hoặc quyền hiện có | Đọc giao dịch và refund. |

[Order routes](../../../backend/apps/order-service/src/orders/orders.controller.ts) · [Internal Order](../../../backend/apps/order-service/src/internal/internal-order.controller.ts) · [Payment routes](../../../backend/apps/payment-service/src/payment-orders/payment-orders.controller.ts) · [Event patterns](../../../backend/libs/common/src/events/event-patterns.ts)

## HTTP đề xuất

API công khai hiện có giữ nguyên access. API mutation mới dùng bearer do Gateway xác minh, downstream kiểm internal secret và quyền role + ownership. Unauthorized trả 401/403 theo guard đang dùng, tài nguyên không tồn tại trả 404. Body sai trả 400. State, version hoặc terms stale trả 409. Upstream pricing không phản hồi/không đáng tin cậy trả 503 theo quy ước baseline.

| Route | Request và response đề xuất | Validation và replay |
| --- | --- | --- |
| POST `/orders/:id/inspection` | Assigned Worker gửi `{clientReportId,actualCondition,arrivalConfirmed,photos:[{publicId,uploadReceipt}],recommendation,extraCost?}`. Recommendation `retain_price\|additional_cost`, extraCost gồm `itemName,amount,reason`. Trả InspectionView. | confirmed, base paid, điều kiện BD-02. Đề xuất mô tả 1–2000 ký tự sau trim, 1–5 ảnh khác nhau, amount nguyên dương và trong miền DECIMAL(12,2), lý do khi tăng. Deadline server 30 phút từ submittedAt, không gia hạn khi replay. Xác minh receipt và lấy URL từ nguồn kiểm chứng. Duplicate cùng ID/cùng nội dung trả báo cáo đã lưu. Report khác sau khi nộp: `INSPECTION_REPORT_CONFLICT`. |
| POST `/orders/:id/inspection/decision` | Customer owner gửi `{reportId,requestId,decision,inspectionPerformed?}`, decision `accept_original\|accept_extra_cost\|reject_repair`. Trả InspectionView và trạng thái Order. | Kiểm report, quyền, BD-02/04/05, object Extra Cost liên kết. Cùng requestId/cùng nội dung replay, cùng lựa chọn đã ghi trả kết quả đã lưu, khác lựa chọn trả `INSPECTION_DECISION_CONFLICT` trừ chuyển được BD-05 cho phép. A/B xác nhận đề xuất. C nhận retain_price chưa quyết định hoặc additional_cost chưa trả, yêu cầu inspectionPerformed=true; replay giữ ID. Giá gốc đã chấp nhận dùng luồng hủy hiện có, không đổi quyết định qua C. B đã ghi được bảo toàn khi C tạo resolution riêng. A chỉ retain_price, B chỉ additional_cost; accept A/B xác nhận report (inspectionPerformed nếu gửi phải true). |
| GET `/orders/:id`, GET `/admin/orders` và dispute detail hiện hành | Thêm `inspectionFeeSnapshot`, `inspectionPolicyVersion`, `inspectionAcknowledgedAt`, `inspection: InspectionView \| null`, `canStartRepair` tùy projection. | Additive. Snapshot null là legacy. Các field tài chính hiển thị actual khi xác minh xong. GET ở Admin giữ guard hiện tại. |
| POST `/orders/:id/start`, extra-cost reserve/checkout | Giữ request hiện có. Expose `INSPECTION_APPROVAL_REQUIRED` hoặc `INSPECTION_EXTRA_PAYMENT_REQUIRED` cho start. | Chỉ reserve ở confirmed nếu khoản phụ phí gắn report được duyệt. Attempt cũ không thay paid. Giữ guard start cho đơn legacy. |
| GET `/internal/orders/:orderId/inspection-resolution` | Payment đọc `{orderId,customerUserId,workerUserId,decisionId,disposition,inspectionFeeSnapshot}` để xác minh kết quả hủy. | ID và snapshot phải trùng dữ liệu đã commit. Giữ endpoint internal. Producer ghi selection một lần. |
| POST `/internal/orders/:orderId/settlement-claim` | Mở rộng request cũ bằng `purpose?: 'inspection'` và `decisionId?: string`. Release dùng claim đã ghi. | Chỉ cấp claim kiểm tra cho cancelled với disposition phù hợp, sau điều kiện BD-01/06. Claim thông thường giữ hành vi hiện tại và vẫn cần completed. |

`InspectionView` đề xuất gồm `reportId`, `submittedAt`, `decisionDeadlineAt`, `actualCondition`, `photos[{id,mediaUrl}]`, `recommendation`, `extraCostId`, `decision`, `decisionId`, `decidedAt`, `financialStatus` và `breakdown`. `breakdown` gồm `paidAmount,priorRefundAmount,refundAmount,inspectionGross,platformFee,workerEarning` dạng chuỗi hoặc null. `financialStatus`: `pending\|refunded\|settled\|completed\|needs_review` hoặc null. Trạng thái tổng completed phản ánh tất cả bước cần thiết được xác minh. Không đưa receipt hoặc định danh ledger nội bộ ra ứng dụng.

## Event contracts

Giữ envelope, event ID, eventVersion và retry theo infrastructure hiện có. Payload dưới đây liệt kê phần HG-111. Producer/consumer phải kiểm tra ID, phiên bản, đơn vị tiền và điều kiện theo trạng thái. Phiên bản cũ phải thuộc luồng tương thích hoặc vào đối soát khi thiếu tiền đề. Kiểm tra từng allowlist/subscription trước activation.

| Event | Hiện có / đề xuất | Producer → Consumer | Payload và idempotency |
| --- | --- | --- | --- |
| `service_request.published`, `bid.submitted` | Hiện có | Order/Bidding → consumer hiện hữu | Giữ contract. Điều kiện phí kiểm tiếp qua Order eligibility. |
| `order.created` | T03 mở rộng additive | Order → Payment, Tracking, Notification và consumer hiện hữu | Đơn bật Inspection thêm snapshot và phiên bản. Legacy có thể omit cả hai. Payment dùng orderId duy nhất và từ chối replay mâu thuẫn snapshot hoặc version. |
| `order.inspection.reported` | Mới | Order → Notification | orderId, orderCode, customerUserId, workerUserId, reportId, recommendation, occurredAt, decisionDeadlineAt. Dedup eventId và notification theo report/recipient. |
| `order.inspection.decided` | Mới | Order → Notification | orderId, reportId, decisionId, actor/participant IDs, decision, occurredAt. Dedup theo decision và recipient. |
| `order.extra_cost.created/approved/rejected/cancelled` | Hiện có, liên kết additive nếu cần | Order → Payment và Notification | Giữ tên từng event; thêm reportId tùy trường hợp. `approved` báo yêu cầu trả tiền. Dedupe theo extraCostId và trạng thái. |
| `order.cancelled` | Mở rộng additive | Order → Payment, Tracking, Notification | Thêm `inspectionDisposition: 'valid_inspection_fee' \| 'no_inspection_fee'`, decisionId và snapshot cho đơn enabled. Payment xác minh với Order và ghi một intent, ngăn generic full-refund chạy song song. Legacy giữ payload hiện có. |
| `payment.succeeded/failed`, `payment.extra_cost.succeeded/failed` | Hiện có | Payment → Order và consumer hiện hữu | Giữ event, đối chiếu orderId/paymentId/extraCostId/attemptId khi có. Failure cũ không hạ paid, success cũ không mở lại đơn đã hủy. |
| `payment.refunded`, `payment.settled` | Hiện có | Payment → Order và consumer hiện hữu | Giữ ý nghĩa từng bước ledger, thêm purpose/decisionId khi cần để phân biệt projection và thông báo. Dedup theo refund/settlement operation. |
| `payment.inspection.resolved` | Mới | Payment → Order, Notification | orderId, paymentId, decisionId, participant IDs, trạng thái cuối, breakdown, occurredAt. Phát sau chứng thực Wallet cho các bước cần thiết. Canonical outcome dedup theo paymentId + decisionId. |

Event retry có thể tới ngoài thứ tự. Handler dùng snapshot/ID và khóa DB service sở hữu. Tách pending, cần đối soát và kết quả đã xác minh. Tránh gửi thông báo trùng ở cả event thường và event tổng hợp bằng policy theo purpose và recipient.

### BD-02 — Timeout đã duyệt (2026-12-24)

T04 chỉ lưu deadline và event. T05 ghi quyết định của khách dưới khóa Order; T06 thực thi timeout khi deadline đã qua, báo cáo hợp lệ, chưa có quyết định/dispute hoặc debit phụ phí. Dùng disposition giữ snapshot, hoàn phần còn đủ điều kiện, không thu phí lần hai. Admin/Dispute phải cho phép khiếu nại sau timeout; T07–T08 chưa thực thi trước duyệt BD-01/03/05/06. T10 thông báo lúc nộp và khi còn 5 phút. T09 ghi rõ điều khoản 30 phút/khả năng khiếu nại trước checkout.

### T05 — Decision và prestart charge

Order GET/reserve extra cost internal thêm `inspectionDecisionId` chỉ khi Order confirmed, base paid, report có B do customer ghi và khoản extra liên kết đúng approved. Payment kiểm decision marker và reservation trước debit; event success thêm `attemptId` additive, Order chỉ nhận success/failure của khoản inspection khi khớp active attempt, số tiền và participants. A/B dưới khóa Order, replay giữ decision ID; start chỉ khi base paid và A hợp lệ hoặc B có đúng linked extra paid. Generic extra cost không được thay đổi khoản inspection. T06 xử lý C/timeout/hủy; T07–T08 tiếp tục theo BD-01/03/06 đã duyệt; production off.

### T06 — Cancellation disposition và appeal

Order lưu một resolution ID trên Order, snapshot không đổi, cause/actor/request ID để audit. C ghi resolution riêng, không sửa lịch sử B. POST cancel trước report no_inspection_fee, sau report chỉ Customer có quyền hủy giữ phí, Worker/Admin dùng dispute. Pending/bất định khóa hủy; timeout scanner 15s kiểm deadline bền vững và recheck khóa Order. Admin resolve-dispute với action cancel cần inspectionDisposition; resume confirmed không reset deadline và không timeout sau khi dispute; không complete trước sửa, không resume đơn đã hủy. Khiếu nại sau hủy 24h, chỉ Customer, giữ nguyên cancellation ID/time; kết luận tạo event order.inspection.resolution_updated cùng ID. Internal resolution trả thêm orderStatus, appealDeadlineAt, appealResolvedAt, cancelledAt, cancellationReason. Payment fail closed trước T07, không chạy generic refund.

### T07 — Durable refund intent

Payment inbox ghi một intent theo paymentId và decisionId, xác minh snapshot/actors. Worker poll Order internal ngoài transaction; recheck Payment lock, attempt, funded base+extra, claim và refund đã verified. Reserve phần còn lại bằng Refund hiện hữu, operation ID ổn định; không tạo zero refund. Với appeal lỗi thợ sau hoàn phần repair, dùng cùng intent và một adjustment refund cho phần phí còn giữ. Generic refund bị chặn khi intent tồn tại, settlement giữ frozen/releaseAt null tới T08. Hoàn tiền tiếp tục dùng RefundsService.resumeApproved và Wallet verified transfer.

### T08 financial projection (implemented locally; integration gate BLOCKED)

Order settlement claim accepts `purpose: inspection` and exact resolution `decisionId`; standard claim remains for repairs. Payment waits for verified refunds, cancelled source, and appeal deadline or Admin resolution, then uses existing settlement operation/lease/fence with fee snapshot as gross and worker earning, platform fee zero. `payment.inspection.resolved` carries resolution ID, payment/customer/worker IDs, `status: completed`, and whole-VND string breakdown (`paidAmount`, `priorRefundAmount`, `refundAmount`, `inspectionGross`, `platformFee`, `workerEarning`). Order validates conservation and immutable snapshot, projects `inspectionFinancialStatus` pending/completed and `inspectionFinancialBreakdown`, also on report detail as financialStatus/breakdown. Report exposes `decisionResumedAt` to distinguish resumed decision from elapsed timeout. Do not treat pending as transferred.

### T10 Notification checkpoint

- New v1 `order.inspection.reminder`: Order → Notification, orderId, reportId, customerUserId, workerUserId, recommendation, occurredAt, decisionDeadlineAt. Persist reminderEnqueuedAt and outbox event atomically under Order lock; only during last five minutes while confirmed/paid/unanswered/no dispute, no reminder after resumed decision. Consumer skips expired reminder; push retry also checks deadline.
- Existing `order.extra_cost.approved` with reportId + decisionId alerts customer to pay; legacy unlinked event remains silent. Decision goes to worker; C and cancellation dedup using same resolution/recipient; appeal outcome informational only. `payment.refunded` adds purpose=inspection, decisionId only when refund ID matches intent initial/appeal refund; generic notification suppressed in favor of verified `payment.inspection.resolved`. Canonical outcome validates whole-VND conservation, zero commission, and dedup by paymentId+decisionId+recipient. No financial values/evidence sent in push text. Order category uses existing mobile deep link.


### T13 — cancellation compatibility and explicit current report

`POST /orders/:id/cancel` accepts canonical `{reason, inspectionReportId?}`. Historical Mobile `{cancelReason}` is accepted as a backward-compatible alias for reason. Trusted Gateway header is required; role/participant checks remain. Legacy or enabled-before-report orders cancel without a report ID; after a report, only customer can cancel through this route and must explicitly acknowledge the **current report ID**, after seeing the immutable fee in the Mobile confirmation dialog. A missing/mismatched report ID returns 409 `INSPECTION_CANCEL_TERMS_REQUIRED` without state, outbox or money change. This also protects a client opened before the report was submitted. Old dialog without inspection context is directed to order detail. Existing C decision (with `inspectionPerformed: true`), deadline timeout, and Admin dispute paths are unchanged.
