# HG-111 — Thiết kế đề xuất

Tất cả cơ chế dưới đây là đề xuất. [Business decisions](03-business-decisions.md) điều khiển các nhánh phụ thuộc chính sách.

Chọn luồng con trong confirmed. Thêm trạng thái Order công khai sẽ kéo theo thay đổi Tracking, bộ lọc, lịch thợ và UI hiện có. Chỉ thêm một cờ approved không đủ để phân biệt thiếu báo cáo, chờ khách, chờ tiền, dispute và trạng thái tài chính.

## Hiện tại

```mermaid
stateDiagram-v2
    [*] --> created: Thợ chấp nhận proposal
    created --> confirmed: Thợ xác nhận sẵn sàng
    created --> cancelled
    confirmed --> cancelled
    confirmed --> in_progress: Quyền và điều kiện thanh toán hiện có
    in_progress --> awaiting_customer_confirmation
    awaiting_customer_confirmation --> in_progress: Làm lại
    awaiting_customer_confirmation --> completed
    in_progress --> disputed
    awaiting_customer_confirmation --> disputed
    completed --> disputed: Trong cửa sổ khiếu nại
    disputed --> cancelled: Khi được phép
    disputed --> completed: Khi được phép
    disputed --> in_progress: Khi được phép
    disputed --> awaiting_customer_confirmation: Khôi phục trạng thái
```

## Sau thay đổi

```mermaid
stateDiagram-v2
    state "confirmed" as Confirmed {
        [*] --> WaitingReport
        WaitingReport --> WaitingDecision: Nộp biên bản
        WaitingDecision --> Ready: Duyệt giá gốc
        WaitingDecision --> WaitingExtraPayment: Duyệt phụ phí
        WaitingExtraPayment --> WaitingExtraPayment: Lỗi thanh toán, thử lại
        WaitingExtraPayment --> Ready: Khoản liên kết đã paid
    }
    [*] --> created
    created --> Confirmed
    created --> cancelled
    Confirmed --> cancelled: Hủy hoặc dừng sau kiểm tra
    Confirmed --> disputed: Khiếu nại kiểm tra
    disputed --> Confirmed: Tiếp tục kiểm tra
    disputed --> cancelled: Kết luận hủy
    Ready --> in_progress: Start và guard hiện có
    Confirmed --> in_progress: Legacy
    in_progress --> awaiting_customer_confirmation
    awaiting_customer_confirmation --> in_progress: Làm lại
    awaiting_customer_confirmation --> completed
    in_progress --> disputed
    awaiting_customer_confirmation --> disputed
    completed --> disputed: Cửa sổ hiện có
```

Luồng dispute khi đã sửa tiếp tục theo quy tắc baseline. Không dùng nhánh Admin complete để vượt qua kiểm tra trước sửa.

## Quyền và dữ liệu

- Publish chốt marker theo BD-07/08, kể cả draft tạo trước kích hoạt. Request cũ đã publish giữ marker null. Backend kiểm tra range giá draft so với sàn trước khi publish và báo khách nếu range không còn hợp lệ. Bidding và proposal lấy `max` giữa sàn gốc đã chốt lúc publish và phí Catalog hiện hành. Catalog lookup nội bộ đọc trực tiếp. Khi accept, đọc Catalog theo BD-09, kiểm tra giá và nguồn, giữ thứ tự khóa request/proposal và ghi snapshot bất biến cùng transaction tạo Order và `order.created`. Checkout dùng terms của chính Order. Snapshot 0 vẫn qua kiểm tra.
- Xác nhận của khách gắn với Order, chủ đơn, phí, phiên bản chính sách và thời điểm. Kiểm tra tại Payment open và trước debit. Ghi nhận với dữ liệu backend. Order report chỉ nhận của assigned Worker khi confirmed, đã trả tiền gốc và đạt điều kiện tới nơi đã duyệt. Đính kèm ảnh dựa trên receipt của uploader, cố định biên bản đã gửi. Dùng loại evidence `inspection`. Khi finish chỉ dùng evidence `work` theo quy tắc hiện có.
- Mutation dùng khóa Order. Biên bản và quyết định có ID ổn định. Retry cùng nội dung trả kết quả trước, xung đột trả 409. Thay đổi sau lỗi phụ phí theo BD-05. Khóa phạm vi approval, cancel, dispute và reserve/debit cho đúng extraCostId, attempt và trạng thái.
- Từ chối hợp lệ kết thúc bằng cancelled có disposition phân biệt với full refund. Với lỗi thợ hoặc hủy trước kiểm tra hợp lệ, entitlement 0. Chốt commission, thời điểm release, điều kiện hợp lệ và quyền khiếu nại theo BD-01–06.

## Giữ giá gốc

```mermaid
sequenceDiagram
    participant C as Khách
    participant W as Thợ
    participant O as Order
    participant P as Payment
    participant L as Wallet
    participant M as RabbitMQ
    C->>O: Xác nhận snapshot và chính sách
    C->>P: Thanh toán giá gốc
    P->>O: Kiểm tra eligibility và acknowledgement
    P->>L: Debit Point vào escrow
    P-->>M: payment.succeeded
    M-->>O: Xác nhận tiền gốc
    W->>O: Nộp biên bản và ảnh
    O-->>M: order.inspection.reported
    C->>O: Duyệt giữ giá
    O-->>M: order.inspection.decided
    W->>O: Start qua guard
```

## Tăng giá

```mermaid
sequenceDiagram
    participant W as Thợ
    participant C as Khách
    participant O as Order
    participant M as RabbitMQ
    participant P as Payment
    participant L as Wallet
    W->>O: Nộp biên bản và đề xuất phụ phí
    C->>O: Duyệt đúng khoản Extra Cost
    O-->>M: order.extra_cost.approved
    M-->>P: Chuẩn bị charge
    C->>P: Trả phụ phí bằng Point
    P->>O: Reserve theo extraCostId và attemptId
    P->>L: Debit phụ phí
    alt Thành công
        P-->>M: payment.extra_cost.succeeded
        M-->>O: Đánh dấu đúng khoản paid
        W->>O: Start qua guard
    else Thất bại
        P-->>M: payment.extra_cost.failed
        M-->>O: Giữ khóa start
        C->>P: Retry theo quyết định đã duyệt
    end
```

## Từ chối sửa

```mermaid
sequenceDiagram
    participant C as Khách
    participant O as Order
    participant M as RabbitMQ
    participant P as Payment
    participant L as Wallet
    participant N as Notification
    C->>O: Xác nhận kiểm tra hợp lệ và từ chối sửa
    O->>O: Khóa Order, ghi quyết định và outbox cùng transaction
    O-->>M: order.cancelled kèm disposition
    M-->>P: Lưu phương án dựa trên số đã thu
    P->>L: Hoàn số đủ điều kiện
    P->>O: Xin claim kiểm tra khi đủ điều kiện giải ngân
    P->>L: Giải ngân phí theo snapshot
    P-->>M: Kết quả đã đối soát
    M-->>O: Cập nhật kết quả
    M-->>N: Thông báo khách và thợ
```

## Phục hồi hoàn và giải ngân

```mermaid
sequenceDiagram
    participant P as Payment reconciler
    participant D as Payment DB
    participant L as Wallet
    participant O as Order
    P->>D: Đọc intent bền vững và khóa Payment
    P->>L: Lookup operation hoàn
    alt Refund chưa commit và có thể chạy
        P->>L: Gửi lại cùng operation ID
    else Refund đã commit
        P->>D: Ghi nhận transfer hoàn
    else Chưa rõ kết quả
        P->>D: Giữ reservation, retry hoặc needs_review
    end
    opt Refund đã xác minh hoặc bằng 0
        P->>O: Xin hoặc tiếp tục claim kiểm tra
        P->>L: Lookup hoặc gửi lại settlement operation
        P->>D: Ghi transfer và outbox kết quả khi đã xác minh
        P->>O: Xác nhận claim theo cơ chế retry
    end
```

- Payment khóa Payment cha, đối chiếu Order disposition/snapshot với snapshot cục bộ. Tính nguồn còn đủ điều kiện từ debit đã xác minh, sau khi trừ refund hoàn tất và giải ngân tương ứng. Với disposition hưởng phí, entitlement theo snapshot đã được duyệt, phần hoàn mới bằng nguồn còn đủ điều kiện trừ entitlement. Với disposition không hưởng phí, entitlement bằng 0. Một charge thành công có thể đã nằm trong Payment.amount. Khoản bù trừ debit đến muộn có nhánh riêng. Khoản đang xử lý hoặc số liệu mâu thuẫn giữ chờ hoặc needs_review.
- Với phí 0, chỉ hoàn nếu đủ điều kiện. Nếu tổng đủ điều kiện bằng phí, bỏ qua refund 0. Nếu escrow dưới entitlement hoặc đã giải ngân bất thường, chuyển đối soát. Dùng ledger cân bằng và các loại bút toán hiện có.
- Order/Payment ghi outbox trong transaction. Consumer dedup theo event ID và khóa ngữ nghĩa. Đọc lại authority khi thiếu tiền đề, xếp retry hữu hạn, bảo toàn terminal state và log/replay có kiểm soát. Notification retry riêng. Các bảo đảm phục hồi cần bằng chứng theo [test plan](07-testing-plan.md).
