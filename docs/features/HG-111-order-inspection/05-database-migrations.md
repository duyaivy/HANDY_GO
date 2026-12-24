# HG-111 — Database migrations

| Database owner | Thay đổi tối thiểu | Invariant |
| --- | --- | --- |
| Catalog | T01 thêm `catalog_service.services.inspection_fee NUMERIC NULL` bằng `backend/apps/catalog-service/prisma/migrations/20261223160400_add_service_inspection_fee/migration.sql` | CHECK giới hạn VND nguyên 0..9999999999. NUMERIC không cố định số chữ số thập phân để CHECK nhận được dữ liệu gốc và từ chối cả giá trị như 0,001 có thể bị làm tròn khi ghi vào DECIMAL(12,2). Null chưa cấu hình, hàng cũ giữ null. |
| Order | T02 thêm marker `inspection_policy_version VARCHAR(40) NULL` trên service_requests qua `backend/apps/order-service/prisma/migrations/20261223161600_add_request_inspection_policy/migration.sql`. T03 thêm snapshot và acknowledgement version/by/at trên orders qua `backend/apps/order-service/prisma/migrations/20261223165700_add_order_inspection_snapshot/migration.sql`. CHECK ràng buộc phí nguyên, không vượt giá, đủ cặp phí/version và đúng actor/version khi xác nhận. T04 thêm bảng `order_inspections` với orderId unique, clientReportId, fingerprint, condition, recommendation, submittedAt, decisionDeadlineAt, extraCostId unique nếu có; liên kết ảnh inspection. T05 bổ sung decisionId unique, decisionRequestId, decision, decidedByUserId, decidedAt nullable qua `20261224090000_add_inspection_decisions/migration.sql`; CHECK đủ trường, lựa chọn khớp recommendation, trước deadline. T06 migration Order `20261224093000_add_inspection_resolution`: thêm resolution/disposition/cause/actor/request ID, deadline appeal 24h và resolvedAt; giữ A/B, thêm decisionResumedAt cho report resume sau dispute. CHECK ràng buộc ID, snapshot policy, trạng thái, deadline; legacy null. Migration T04: `20261224083000_add_order_inspections/migration.sql`. | Marker của hàng cũ giữ null. Snapshot chỉ được ghi lúc tạo và giữ bất biến bằng write path và test. Một báo cáo có thẩm quyền trên mỗi đơn, khóa Order cho thao tác liên quan. Giữ OrderStatus hiện có. |
| Payment | T03 thêm nullable `inspection_fee_snapshot BIGINT` và `inspection_policy_version VARCHAR(40)` trên payments qua `backend/apps/payment-service/prisma/migrations/20261223165800_add_payment_inspection_snapshot/migration.sql`. T07 migration `20261224100000_add_inspection_financial_resolutions` thêm bảng `payment_inspection_resolutions` cho ý định, bước điều phối, allocation, liên kết Refund/Settlement và transfer, retry/needs_review. | Một intent trên paymentId và khóa ngữ nghĩa decisionId, amount nonnegative, tổng bảo toàn, trạng thái đã xác minh không lùi. Không thêm global funding. |
| Bidding, Wallet, Notification, Tracking | Dự kiến dùng schema hiện có. | Nếu contract test chứng minh cần migration Wallet, cập nhật plan và runbook trước, xác minh admission của toàn bộ bút toán. |

Thêm cột nullable, bảng mới, index và check phù hợp. Khoanh vùng lock và tránh scan bảng lớn cho cột additive. Không backfill phí lịch sử. Đơn cũ snapshot null và request đã publish marker null giữ nhánh cũ theo BD-07. Pin migration name theo timestamp hợp lệ ở lúc tạo, cập nhật deployment inventory/compatibility khi yêu cầu.

## Chạy và kiểm tra trên môi trường cô lập

Từ `backend/`, sử dụng PostgreSQL disposable và URL riêng theo đúng schema của Catalog, Payment và Order. Đọc template/runbook của repo. Dùng `DIRECT_URL_*` theo cấu hình Prisma khi cần. Không dùng URL production trong lệnh, log hoặc hồ sơ bàn giao.

```sh
pnpm run prisma:migrate:catalog
pnpm run prisma:migrate:payment
pnpm run prisma:migrate:order
pnpm run prisma:status:catalog
pnpm run prisma:status:payment
pnpm run prisma:status:order
pnpm run prisma:generate
```

- Chụp số hàng và mẫu trạng thái trước/sau, xác minh snapshot null của hàng cũ, tiền 0 hợp lệ, tiền âm/phần lẻ bị chặn, unique key có hiệu lực. Chạy migration lại và kiểm tra không còn pending.
- Chạy migration test trong CI và smoke với producer/consumer cũ, sau đó mới bật tạo request mới. Sau activation kiểm tra snapshot ổn định khi đổi Catalog và payment/ledger của mẫu sandbox.
- Rollback giữ cột/bảng và ledger. Tắt tiếp nhận đơn mới trước, vẫn phục vụ đơn đã bật và reconciliation. Chi tiết quyền rollback và migration hash ở [runbook release](08-deployment-rollback.md). [Package scripts](../../../backend/package.json#L38) · [Production runbook](../../../backend/deploy/production/README.md)

T08 adds Order `20261224103000_inspection_financial_projection` (nullable status, JSONB breakdown; CHECK requires resolution ID and object for completed projection), and Payment `20261224103000_inspection_settlement_ready` (extends intent state CHECK). Both deploy/status and rerun verified with PGlite 0.6.4 only, not production. Real integration stack still required.
