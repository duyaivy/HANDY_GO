# HG-111 — Handoff context

**Mốc 2026-12-23.** Thư mục này là điểm phục hồi giữa các phiên. Dùng tracker cho chi tiết task, dùng file này cho hành động kế tiếp.

| Trường | Trạng thái |
| --- | --- |
| Current branch | `feature/HG-111_order_inspection`, theo dõi `origin/feature/HG-111_order_inspection`. |
| Base commit | `ed394804b2053ccdcafcdaf179fd5dfd9046d51e` |
| Latest relevant commit | `87223e356c8909d50d420efff0ed1fc0fc334baa` là commit T01. |
| Current phase | Phase 2 đã xác minh. Bước kế tiếp là T03. |
| Completed | Phase 1. T01 VERIFIED, commit `87223e35`. T02 VERIFIED, xem checkpoint Git và bằng chứng test. Xem [bằng chứng](09-progress-tracker.md#bằng-chứng-t01). |
| In progress | Chuẩn bị T03 sau checkpoint T02. |
| Uncommitted changes | T01 và T02 được đóng theo checkpoint riêng. |
| Pending migrations | `20261223160400_add_service_inspection_fee` và `20261223161600_add_request_inspection_policy` đã apply và kiểm status trên PostgreSQL PGlite cô lập. Chưa apply lên môi trường phát hành. Xem [05](05-database-migrations.md). |
| API/event contracts | T01 thêm `inspectionFee?: number` trên create/update và `inspectionFee: string \| null` ở read Service và pricing nội bộ. T02 thêm marker publish, kinh doanh giá hiệu lực ở Bidding/Proposal và contract eligibility. Event payload giữ như baseline. Xem [04](04-api-event-contracts.md). |
| Approved business decisions | Chủ feature đã duyệt triển khai và BD-07–09. Xem [bằng chứng](03-business-decisions.md). |
| Unresolved decisions | Xem [03](03-business-decisions.md). Commission/release, valid inspection, cancel/fault/dispute, quyết định giá và phụ phí, legacy/rollout, pricing linearization. |
| Known bugs và conflicts | Chưa có bug HG-111 được xác nhận bằng test. Baseline không hỗ trợ evidence/Extra Cost/dispute ở confirmed, hủy hiện có refund toàn phần theo điều kiện, settlement yêu cầu completed và tính commission. Xem [01](01-source-code-analysis.md). |
| Failed tests | RED Catalog 17 fail đúng lý do thiếu tính năng. GREEN cuối Catalog 105 pass, 0 fail. Full backend 2.864 pass, 184 skip, 0 fail. Lệnh, môi trường và lint tại [tracker](09-progress-tracker.md#bằng-chứng-t01). |
| Blocking issues | BD-01–06 còn PENDING. Phần nội dung hoàn/hủy/lỗi thợ/Dispute của checkout phải theo quyết định tương ứng trước khi công bố cho khách. |
| Exact next action | Đọc T03 và prompt Phase 3. Bắt đầu phần độc lập của T03 bằng RED cho lần đọc Catalog lúc acceptProposal, từ chối giá thấp hoặc phí thiếu và ghi snapshot cùng Order. Giữ production off. |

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
