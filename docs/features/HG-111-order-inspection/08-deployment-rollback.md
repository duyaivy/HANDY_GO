# HG-111 — Chuẩn bị release và rollback

Trạng thái: runbook đề xuất. Release cần quyền riêng. Dùng môi trường staging/sandbox để diễn tập trước khi trình duyệt.

## Checklist và thứ tự

- [ ] Duyệt BD-01–09 và kế hoạch, chốt owner triển khai, xác nhận kế hoạch tương thích ứng dụng cũ và cách thiết lập chính sách phí.
- [ ] Ghim SHA/image và danh sách migration, kiểm backup/PITR và xác minh migration từ phiên bản cũ. Dùng [migration commands](05-database-migrations.md) trên staging.
- [ ] Deploy additive schema và consumer hỗ trợ contract mới trước producer bật. Production hiện chạy VPS4 → VPS3 → VPS2 → VPS1. VPS3 chứa Catalog, Wallet và Payment, VPS2 chứa Order/Bidding. Bảo đảm Notification subscriptions và consumers tương thích, giữ activation off. [Service inventory](../../../backend/deploy/production/services.json) · [Orchestrator](../../../backend/deploy/production/orchestrate.py#L25)
- [ ] Rollout Admin/Mobile và xác minh mọi vai trò. Kiểm tra phiên bản cũ có thể tiếp tục đơn legacy. Đảm bảo người dùng có bản app đáp ứng luồng mới trước khi nhận đơn enabled theo BD-08.
- [ ] Xác minh retry/reconciliation đang chạy, backlog, DLQ và dashboard audit. Dùng cấu hình existing Payment inbound retry/reconciler. Chưa phê duyệt biến môi trường mới. Nếu T14 xác định cần một toggle, ghi tên, owner, giá trị mặc định và cách vận hành tại đây trước release.
- [ ] Cấu hình mức phí đã duyệt cho từng dịch vụ. Dùng mẫu legacy, fee 0, phí thiếu, phí đổi sau accept và từ chối sau kiểm tra để đối soát. Bật theo điều kiện BD-08 sau khi có quyền.
- [ ] Ghi bằng chứng TC01–32, hồi quy, build và CI, review không còn P1/P2 blocking. Báo cáo số test pass/fail/skip thực tế, migration applied, khác biệt API, hạn chế đã biết và điều kiện rollback.

## Rollback

Tắt phát sinh request enabled mới trước. Giữ worker/consumer/reconciler hiểu snapshot và disposition cho đơn đang chạy. Kiểm tra số lượng order, refund và settlement đang pending trước khi đổi phiên bản. Hoàn tất hoặc đưa sang đối soát thiệt hại có kiểm soát. Tránh đổi snapshot, chạy down migration, xóa cột hoặc xóa ledger.

Nếu cần quay binary, chỉ chọn bản đã xác minh đọc được dữ liệu và hiểu các intent đã ghi. Runbook deployment có kiểm tra migration hash và có thể yêu cầu thủ công sau additive migration. Khi uncertain Wallet outcome, lookup và giữ operation ID trước mọi replay. [Host rollback](../../../backend/deploy/production/host.py#L52) · [Production runbook](../../../backend/deploy/production/README.md)

## Demo và báo cáo nghiệm thu

1. Admin cấu hình một phí sandbox đã được duyệt. Tạo yêu cầu, thử báo giá thấp rồi gửi giá hợp lệ. Thợ accept và cho thấy snapshot tại checkout.
2. Khách xác nhận chính sách và trả Point. Thợ nộp biên bản và ảnh. Diễn tập A giữ giá và B trả phụ phí, chứng minh start còn khóa trước khi thu thành công.
3. Tạo đơn riêng để làm C. Dừng sau kiểm tra hợp lệ, hiện số hoàn và tiền thợ. Đối chiếu Payment refund ID và Wallet transfer IDs.
4. Tạo đơn legacy hoặc chọn fixture phù hợp để minh họa kết quả trước/sau. Thử phát lại một event tài chính trên staging và kiểm không credit trùng.

Report cuối ghi SHA/release, migration status, trạng thái activation, bằng chứng 32 TC, số lỗi review theo mức, ảnh hưởng API/Mobile cũ, các hạn chế còn lại và người duyệt. Mức độ phục hồi chỉ công bố tới phạm vi đã thử.

### T10 additive migration

Order migration `20261224150000_inspection_reminder_outbox` adds nullable `reminder_enqueued_at` (no historical rewrite). Apply before running new scanner; do not remove the column in rollback of application binaries. Verified on disposable PostgreSQL 16: deploy twice, second no pending. Notification receives new event types after rollout; existing policies/transport remain compatible, feature stays OFF. No staging/production apply.

### HG-111 activation and recovery switches

- `ORDER_INSPECTION_ENABLED=false` (missing also false; only literal `true` creates new inspection-enabled requests). Dev Compose forwards it with false default. Production shared.env reaches the Order service through existing isolated env rendering. Change only after owner approval and staging compatibility gate. Disabling stops new publish markers only; already marked requests and immutable Order snapshots continue their original lifecycle.
- `PAYMENT_INSPECTION_RESOLUTION_ENABLED` defaults enabled outside test; do not set false while inspection refunds/settlements need recovery. Do not disable the deadline scheduler, Payment inbox retry/reconciler or Notification consumers for rollback. Inspect pending intents, refund IDs, settlement claims and DLQ before any binary rollback.
- All HG-111 migrations are additive in Catalog (1), Order (7) and Payment (3). Apply validated migration inventory before starting binaries. Retain old rows/nullable fields; no down migration, no production secret changes. Application rollback to code unaware of inspection snapshots is unsafe once requests are enabled. Keep compatible consumers until in-flight requests/orders and money recovery are drained and audited.


### T14 release candidate checklist (local + CI, not release authorization)

- [x] BD-01–09 approved; no default fee; flag default-off in dev and production sample.
- [x] 11 additive migrations inventory verified by CI #499 on isolated PostgreSQL; local production contract and rollback tests (283 run, 2 skip) passed. Compose validator passed in CI; unavailable locally without Docker.
- [x] CI #499 green including recovery and tracking; final cancellation safety patch requires new exact-head CI.
- [ ] Before activation, prove oldest supported app can still complete legacy postpaid/upfront orders, install new Mobile app and test all four roles. Old app cannot acknowledge new inspection contract; do not enable if users cannot update.
- [ ] On authorized staging/Cloudinary sandbox, execute demo cases with real user/app upload + report, fee 0, fee 50k/300k after Catalog update 70k, A/B and C (paid linked extra), timeout, appeal and admin no-fee, verify ledger operation/transfer IDs. Simulate deadlines in test only.
- [ ] Real staged RabbitMQ/Wallet recovery, staging rollback drill and backup/PITR confirmation; never manipulate production ledger or run down migrations.
- [ ] Independent review of latest head, resolve P1/P2, owner approve release; no merge/deploy or activation here.

Activation rollback: set only the publication switch false and refresh Order after explicit approval. Do not stop workers or remove schema while pending inspection orders/appeals/refunds/settlements exist. Before any binary rollback, use read-only service/DB audit in authorized staging, verify all inspection liabilities and reconciler health. If a compatible rollback image is unavailable, fix forward with publication off. Leave existing production configuration untouched.
