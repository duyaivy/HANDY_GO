# HG-111 — Handoff context

**Mốc 2026-12-23.** Thư mục này là điểm phục hồi giữa các phiên. Dùng tracker cho chi tiết task, dùng file này cho hành động kế tiếp.

| Trường | Trạng thái |
| --- | --- |
| Current branch | `feature/HG-111_order_inspection` tại lúc chuẩn bị hồ sơ. Xác minh lại ở phiên mới. |
| Base commit | `ed394804b2053ccdcafcdaf179fd5dfd9046d51e` |
| Latest relevant commit | Commit bàn giao tài liệu là commit chứa phiên bản này. Lấy SHA bằng `git log -1 --format=%H -- docs/features/HG-111-order-inspection`. Chưa có commit triển khai. |
| Current phase | Đã lưu Phase 1, chờ duyệt kế hoạch và quyết định. |
| Completed | Phân tích nguồn Phase 1 và chuẩn bị workflow. Không có task code verified. |
| In progress | Không có task code được giao. T01 bị chặn bởi phê duyệt. |
| Uncommitted changes | Mốc bàn giao chỉ gồm tài liệu HG-111. Dùng `git status --short --branch` để xác minh thay đổi chưa commit khi tiếp tục. |
| Pending migrations | Chưa viết migration. Các migration dự kiến ở [05](05-database-migrations.md). Không có migration đã chạy. |
| API/event contracts | Baseline và contract đề xuất ở [04](04-api-event-contracts.md). Chưa có contract mới trên runtime. |
| Approved business decisions | Yêu cầu đầu vào ở [00](00-business-requirements.md). Chưa có BD-01–09 được duyệt chi tiết. |
| Unresolved decisions | Xem [03](03-business-decisions.md). Commission/release, valid inspection, cancel/fault/dispute, quyết định giá và phụ phí, legacy/rollout, pricing linearization. |
| Known bugs và conflicts | Chưa có bug HG-111 được xác nhận bằng test. Baseline không hỗ trợ evidence/Extra Cost/dispute ở confirmed, hủy hiện có refund toàn phần theo điều kiện, settlement yêu cầu completed và tính commission. Xem [01](01-source-code-analysis.md). |
| Failed tests | Chưa chạy suite sản phẩm. Không có kết quả fail/pass để kế thừa. |
| Blocking issues | Duyệt triển khai, BD-08 cho T01, các BD liên quan trước task phụ thuộc. |
| Exact next action | Kiểm Git và docs. Nếu quyền và BD-08 đã có bằng chứng, đánh dấu T01 IN_PROGRESS, đọc task T01 trong 06, viết test fee validation Catalog, chạy RED `cd backend && pnpm test apps/catalog-service`. Nếu chưa, giữ BLOCKED và đưa các quyết định cần phê duyệt. |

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
