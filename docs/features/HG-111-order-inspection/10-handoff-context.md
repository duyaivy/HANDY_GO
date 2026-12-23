# HG-111 — Handoff context

**Mốc 2026-12-24.** Thư mục này là điểm phục hồi giữa các phiên. Dùng tracker cho chi tiết task, dùng file này cho hành động kế tiếp.

| Trường | Trạng thái |
| --- | --- |
| Current branch | `feature/HG-111_order_inspection`, theo dõi `origin/feature/HG-111_order_inspection`. |
| Base commit | `ed394804b2053ccdcafcdaf179fd5dfd9046d51e` |
| Latest relevant commit | `81a660b55ef7060d20eaf4edafec7b983dffa6f0` là commit T03, sau T02 `e985f7c6` và T01 `87223e35`. |
| Current phase | Phase 3, T03 đã xác minh và T04 đang chờ quyết định. |
| Completed | Phase 1. T01 VERIFIED, commit `87223e35`. T02 VERIFIED, commit `e985f7c6`. T03 VERIFIED, commit `81a660b5`. Xem [bằng chứng](09-progress-tracker.md#bằng-chứng-t01). |
| In progress | Không có task đang triển khai. T04 BLOCKED. |
| Uncommitted changes | T01, T02 và T03 được đóng theo checkpoint riêng. |
| Pending migrations | Các migration T01–T03 đã apply và kiểm status trên PostgreSQL PGlite cô lập, gồm snapshot/ack Order và snapshot Payment. Chưa apply lên môi trường phát hành. Xem [05](05-database-migrations.md). |
| API/event contracts | T01 thêm `inspectionFee?: number` trên create/update và `inspectionFee: string \| null` ở read Service và pricing nội bộ. T02 thêm marker publish và sàn hiệu lực Bidding/Proposal. T03 thêm snapshot/version vào Order và order.created, xác nhận qua API Order và guard trong open/debit Payment. Xem [04](04-api-event-contracts.md). |
| Approved business decisions | Chủ feature đã duyệt triển khai và BD-07–09. Xem [bằng chứng](03-business-decisions.md). |
| Unresolved decisions | Xem [03](03-business-decisions.md). Commission/release, valid inspection, cancel/fault/dispute, quyết định giá và phụ phí, legacy/rollout, pricing linearization. |
| Known bugs và conflicts | Chưa có bug HG-111 được xác nhận bằng test. Baseline không hỗ trợ evidence/Extra Cost/dispute ở confirmed, hủy hiện có refund toàn phần theo điều kiện, settlement yêu cầu completed và tính commission. Xem [01](01-source-code-analysis.md). |
| Failed tests | T01 Catalog 105 pass. T02 464 pass và 12 skip. T03 431 pass và 1 skip. Các lần GREEN không có fail. Lệnh, RED, môi trường và DB status tại [tracker](09-progress-tracker.md). |
| Blocking issues | BD-02 chặn T04. BD-01, 03–06 còn PENDING cho các task phụ thuộc. Nội dung hoàn/hủy/lỗi thợ/Dispute đưa vào Web/Mobile ở T09 theo các quyết định tương ứng. |
| Exact next action | Chốt BD-02 với chủ feature về khai đã tới nơi, ảnh, mô tả, xác nhận của khách và xử lý vắng mặt/không phản hồi. Ghi bằng chứng vào 03. Sau đó mở T04, đọc 06 và prompt Phase 3, viết test assigned Worker và evidence TC12–14 rồi chạy RED từ `backend/`: `pnpm test apps/order-service/src/orders`. Giữ production off. |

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
