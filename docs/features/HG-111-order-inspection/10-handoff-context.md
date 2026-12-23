# HG-111 — Handoff context

**Mốc 2026-12-23.** Thư mục này là điểm phục hồi giữa các phiên. Dùng tracker cho chi tiết task, dùng file này cho hành động kế tiếp.

| Trường | Trạng thái |
| --- | --- |
| Current branch | `feature/HG-111_order_inspection`, theo dõi `origin/feature/HG-111_order_inspection`. |
| Base commit | `ed394804b2053ccdcafcdaf179fd5dfd9046d51e` |
| Latest relevant commit | `6addb42db05fe4c2e15080a064a6d8b9a71fe9cd` chứa hồ sơ bàn giao. Diff từ baseline chỉ có tài liệu HG-111. |
| Current phase | Phase 2. Catalog đạt nghiệm thu, Bidding chờ nghiệp vụ. |
| Completed | Phase 1. T01 VERIFIED trên working tree với unit/HTTP Catalog và migration DB test. Xem [bằng chứng](09-progress-tracker.md#bằng-chứng-t01). |
| In progress | Không có task đang triển khai. T02 BLOCKED. |
| Uncommitted changes | Working tree trên `6addb42d` chứa code, test và migration Catalog T01, registry `backend/AGENTS.md` và tài liệu HG-111. Migration là tệp mới chưa tracked, index chưa stage. |
| Pending migrations | `20261223160400_add_service_inspection_fee` đã apply và kiểm status trên PostgreSQL PGlite cô lập. Chưa apply lên môi trường phát hành. Xem [05](05-database-migrations.md). |
| API/event contracts | T01 thêm `inspectionFee?: number` trên create/update và `inspectionFee: string \| null` ở read Service và pricing nội bộ. Order chưa consume trường mới, event payload giữ như baseline. Xem [04](04-api-event-contracts.md). |
| Approved business decisions | Chủ feature đã duyệt triển khai và BD-08. Xem [bằng chứng](03-business-decisions.md). |
| Unresolved decisions | Xem [03](03-business-decisions.md). Commission/release, valid inspection, cancel/fault/dispute, quyết định giá và phụ phí, legacy/rollout, pricing linearization. |
| Known bugs và conflicts | Chưa có bug HG-111 được xác nhận bằng test. Baseline không hỗ trợ evidence/Extra Cost/dispute ở confirmed, hủy hiện có refund toàn phần theo điều kiện, settlement yêu cầu completed và tính commission. Xem [01](01-source-code-analysis.md). |
| Failed tests | RED Catalog 17 fail đúng lý do thiếu tính năng. GREEN cuối Catalog 105 pass, 0 fail. Full backend 2.864 pass, 184 skip, 0 fail. Lệnh, môi trường và lint tại [tracker](09-progress-tracker.md#bằng-chứng-t01). |
| Blocking issues | T02 chờ BD-07 và BD-09. T03 trở đi còn dependency theo plan. |
| Exact next action | Xác nhận BD-07 cho draft tạo trước kích hoạt nhưng publish sau và BD-09 về mốc đọc Catalog khi accept cùng phiên bản/nội dung chính sách checkout. Ghi duyệt vào 03. Sau đó đánh dấu T02 IN_PROGRESS, đọc T02 và prompt Phase 2, viết test TC08/09/19 và chạy RED từ `backend/`: `pnpm test apps/bidding-service apps/order-service/src/booking-proposals apps/order-service/src/service-requests apps/order-service/src/internal`. |

## Lệnh kiểm trạng thái

```sh
git status --short --branch
git branch --show-current
git rev-parse HEAD
git worktree list
git log -12 --oneline
git diff --stat
git diff --cached --stat
```

Đọc theo [resume](prompts/00-resume-project.md): AGENTS áp dụng, SKILL.md, README, 00, 03, 06, 09, 10 rồi 04/07 và prompt task. Nếu hồ sơ chưa có trong môi trường mới, chuyển toàn bộ thư mục hoặc commit được phép sang đúng checkout. Không ghi đè thay đổi local.

## Khi cập nhật handoff

Sau mỗi milestone hoặc trước khi rời phiên, ghi SHA, files còn dở, migration status, hợp đồng thay đổi, test đã chạy, lỗi test thật, quyền bị chặn và lệnh kế tiếp. Tệp này dẫn tới bảng chính sách/tracker để tránh sao chép lịch sử. Không lưu secrets, credentials, tokens hoặc thông tin kết nối production.
