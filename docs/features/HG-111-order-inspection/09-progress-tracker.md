# HG-111 — Progress tracker

**Cập nhật:** 2026-12-23 · **Branch dự kiến:** `feature/HG-111_order_inspection` · **Baseline:** `ed394804b2053ccdcafcdaf179fd5dfd9046d51e`

| Trạng thái | Bằng chứng cần có |
| --- | --- |
| NOT_STARTED | Chưa thực hiện task. |
| IN_PROGRESS | Có phạm vi task đang làm, branch và thay đổi/command liên quan. |
| BLOCKED | Ghi dependency hoặc quyền cụ thể, người có thể gỡ và bước xác minh tiếp theo. |
| COMPLETED | Deliverable đã hoàn tất với bằng chứng cho scope task, ví dụ diff và targeted verification. Nếu còn kiểm tra bổ sung, ghi tên ở cột còn lại. |
| VERIFIED | Tất cả acceptance/test bắt buộc của task có kết quả thực, gắn SHA, môi trường và người kiểm. |

## Theo phase

| Phase | Status | Tasks | Việc tiếp theo |
| --- | --- | --- | --- |
| 1 · Analysis and Design | COMPLETED | Phân tích tĩnh và hồ sơ | Chủ feature duyệt plan và BD còn mở. Không có test sản phẩm cho scope hồ sơ. |
| 2 · Catalog và Bidding | BLOCKED | T01–T02 | T01 đã xác minh. T02 chờ BD-07 và BD-09. |
| 3 · Order Inspection | NOT_STARTED | T03–T06 | Sau Catalog/Bidding và BD liên quan. |
| 4 · Payment và Wallet | NOT_STARTED | T07–T08 | Sau disposition contract và duyệt tài chính. |
| 5 · Mobile, Admin, Notification | NOT_STARTED | T09–T10 | Sau contract tương ứng. |
| 6 · Integration Testing | NOT_STARTED | T11 | Chuẩn bị stack cô lập và evidence. |
| 7 · Regression Testing | NOT_STARTED | T12 | Sau T11. |
| 8 · Code Review | NOT_STARTED | T13 | Sau T11–T12. |
| 9 · Release Preparation | NOT_STARTED | T14 | Sau review, staging và quyền phát hành. |

## Theo task

Ký hiệu `—` là chưa có dữ liệu. Nhánh `HG-111 local` dưới đây là `feature/HG-111_order_inspection` và có nhánh theo dõi tương ứng trên `origin`. Các cột SHA, PR, test cập nhật ngay sau task, commit hoặc phase milestone.

| Task | Status | Dependency | Assignee | Branch | Commit | PR | Test command | Result | Còn lại | Next action | Last updated |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| T01 | VERIFIED | Duyệt triển khai và BD-08 đã APPROVED | Codex | HG-111 local | Working tree trên `6addb42d` | — | `./node_modules/.bin/vitest run apps/catalog-service`, Prisma migrate deploy/status | 105 pass, 0 fail, 0 skip. Migration DB test đạt. | Commit local chưa tạo | Chờ BD-07 và BD-09 cho T02 | 2026-12-23 |
| T02 | BLOCKED | BD-07, BD-09 | — | HG-111 local | — | — | — | Chưa chạy | Chủ feature duyệt hai BD | Khi đủ điều kiện, mở T02 và chạy RED Bidding/Order | 2026-12-23 |
| T03 | NOT_STARTED | T02, BD-07–09 | — | HG-111 local | — | — | — | Chưa chạy | Dependencies | Mở task snapshot/ack | 2026-12-23 |
| T04 | NOT_STARTED | T03, BD-02 | — | HG-111 local | — | — | — | Chưa chạy | Dependencies | Mở task report/evidence | 2026-12-23 |
| T05 | NOT_STARTED | T04, BD-02/04/05 | — | HG-111 local | — | — | — | Chưa chạy | Dependencies | Mở task decision/extra | 2026-12-23 |
| T06 | NOT_STARTED | T05, BD-02–06 | — | HG-111 local | — | — | — | Chưa chạy | Dependencies | Mở task disposition/dispute | 2026-12-23 |
| T07 | NOT_STARTED | T03, T06, BD-01/03/05/06 | — | HG-111 local | — | — | — | Chưa chạy | Dependencies | Mở task refund intent | 2026-12-23 |
| T08 | NOT_STARTED | T07, BD-01/06 | — | HG-111 local | — | — | — | Chưa chạy | Dependencies | Mở task settlement/recovery | 2026-12-23 |
| T09 | NOT_STARTED | T01–T06, T08, BD-02/04/05/08/09 | — | HG-111 local | — | — | — | Chưa chạy | Dependencies | Mở task Mobile/Admin | 2026-12-23 |
| T10 | NOT_STARTED | T04–T08 | — | HG-111 local | — | — | — | Chưa chạy | Dependencies | Mở task Notification | 2026-12-23 |
| T11 | NOT_STARTED | T01–T10 | — | HG-111 local | — | — | — | Chưa chạy | Dependencies | Chạy matrix tích hợp | 2026-12-23 |
| T12 | NOT_STARTED | T11 | — | HG-111 local | — | — | — | Chưa chạy | Dependencies | Chạy hồi quy/compatibility | 2026-12-23 |
| T13 | NOT_STARTED | T11–T12 | — | HG-111 local | — | — | — | Chưa chạy | Dependencies | Chuẩn bị review package | 2026-12-23 |
| T14 | NOT_STARTED | T13, BD-08/09 | — | HG-111 local | — | — | — | Chưa chạy | Dependencies | Diễn tập staging và bàn giao | 2026-12-23 |

## Bằng chứng chuẩn bị hồ sơ

Phân tích Phase 1 đối chiếu nguồn tại baseline trong 01. Commit bàn giao chỉ chứa tài liệu. Lấy SHA bằng `git log -1 --format=%H -- docs/features/HG-111-order-inspection`. Chưa có commit triển khai, PR hay báo cáo test sản phẩm. Bằng chứng bàn giao hồ sơ gồm kiểm kê 23 tệp, đường dẫn nội bộ, TC01–TC32, 14 task và 6 khối Mermaid. Đây là kiểm tra cấu trúc/độ phủ tài liệu. Khi phát sinh test, ghi dạng `[ngày] TASK — SHA — command — môi trường — pass/fail/skip — evidence — next action`.

## Đối chiếu khi tiếp tục

- 2026-12-23, `6addb42db05fe4c2e15080a064a6d8b9a71fe9cd`, checkout local. `git status --short --branch` ghi nhận checkout sạch tại lúc tiếp nhận. `git diff --name-only ed394804...HEAD -- backend frontend mobile` không trả tệp. Mã Catalog hiện có quyền tạo/cập nhật, kiểm tra khoảng giá gốc và lookup giá trực tiếp. Schema, DTO, service và test Catalog chưa có `inspectionFee`.
- Tại lần đối chiếu trước phê duyệt, tìm kiếm GitHub theo HG-111 và theo nhánh không trả về issue hoặc PR trong phạm vi truy vấn. T01 khi đó BLOCKED và chưa có test.

## Bằng chứng T01

Codex xác minh ngày 2026-12-23 trên working tree của nhánh `feature/HG-111_order_inspection`, HEAD `6addb42db05fe4c2e15080a064a6d8b9a71fe9cd`. Thay đổi và migration nằm trong working tree, index chưa stage. Các lệnh dưới chạy từ `backend/`.

- RED: `./node_modules/.bin/vitest run apps/catalog-service` trên macOS với loopback cho Supertest. 17 fail, 86 pass. Validation chưa nhận field, create/update chưa ghi phí và pricing chưa trả field. Lần chạy đầu trong sandbox vướng EPERM khi bind cổng. `pnpm test apps/catalog-service` dừng ở bước tải pnpm 10.17.1 do registry không truy cập được để kiểm chữ ký. Dùng Vitest đã cài để chạy cùng test script.
- GREEN cuối: cùng lệnh Catalog, 8 suite, 105 pass, 0 fail, 0 skip. Có phí 0, phí dương và cận trên, trường không gửi khi PATCH, từ chối input sai hoặc thiếu quyền, phản hồi 409 khi cập nhật cạnh tranh, invalidation và giá đọc trực tiếp. Suite backend `./node_modules/.bin/vitest run` có 2.864 pass, 184 skip, 0 fail.
- Migration: `./node_modules/.bin/prisma generate --schema=apps/catalog-service/prisma/schema.prisma` thành công. Chạy `./node_modules/.bin/prisma migrate deploy` và `migrate status` với `--schema=apps/catalog-service/prisma/schema.prisma --config=apps/catalog-service/prisma.config.ts` trên PostgreSQL PGlite 0.4.3 cô lập trong bộ nhớ. Nạp bốn migration cũ và một hàng legacy trước khi apply migration T01. Hàng cũ giữ null. Ghi 0, 50000, 9999999999 thành công. Ghi số âm, phần lẻ dưới một xu, vượt trần, NaN và Infinity bị CHECK từ chối với SQLSTATE 23514. Deploy lại không còn pending và status báo schema up to date.
- `./node_modules/.bin/tsc --noEmit -p tsconfig.build.json`, `./node_modules/.bin/tsc --noEmit -p tsconfig.prisma.json` và `./node_modules/.bin/oxlint apps/catalog-service/` đều exit 0. Lint backend đầy đủ exit 0, có 10 cảnh báo ở Message và User Trust ngoài diff T01. `git diff --check` đạt.
- Review độc lập theo Superpowers không ghi nhận lỗi chặn. Hai lưu ý khi rollout là CHECK xác thực khi ALTER có thể quét bảng và cache chi tiết danh mục cũ có thể thiếu trường trong service lồng nhau đến khi hết TTL hoặc bị invalidation. Pricing internal và API Service thuộc contract T01 dùng đường đọc mới.
