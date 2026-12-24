# HG-111 — Handoff context

**Mốc 2026-12-24.** Thư mục này là điểm phục hồi giữa các phiên. Dùng tracker cho chi tiết task, dùng file này cho hành động kế tiếp.

| Trường | Trạng thái |
| --- | --- |
| Current branch | `feature/HG-111_order_inspection`, theo dõi `origin/feature/HG-111_order_inspection`. |
| Base commit | `ed394804b2053ccdcafcdaf179fd5dfd9046d51e` |
| Latest relevant commit | `3d2de18f03062079bf7e5fcf3f1f5a7b383b6205` (T05 local), sau T04 `a8c84da7`, T03 `81a660b5`, T02 `e985f7c6`, T01 `87223e35`. |
| Current phase | Phase 3; T05 VERIFIED, T06 BLOCKED. |
| Completed | Phase 1; T01–T05 VERIFIED. Xem [tracker](09-progress-tracker.md). |
| In progress | Không có task đang chạy. |
| Uncommitted changes | Không có sau commit checkpoint T05. Local branch ahead origin, chưa push. |
| Pending migrations | T01–T05 verified PGlite; T05 migration Order `20261224090000_add_inspection_decisions` deploy/status và legacy fixture đạt. Chưa apply staging/production. |
| API/event contracts | [04](04-api-event-contracts.md): T04 report/ảnh/deadline/outbox; T05 POST inspection/decision A/B, decision audit, Extra Cost eligibility có inspectionDecisionId và success event có attemptId; canStartRepair lấy từ quyết định đã xác minh + payment. C, timeout, hậu khiếu nại và tài chính ở T06–T08; reminder ở T10. |
| Approved business decisions | BD-02, BD-04/05 và BD-07–09; quyền triển khai APPROVED. Xem [03](03-business-decisions.md). |
| Unresolved decisions | BD-03/06 chặn T06; BD-01/03/06 chặn T07–T08. |
| Known bugs và conflicts | Feature giữ off. C bị từ chối tới T06. Không có lệnh tự hủy/thu/hoàn/giải ngân ở T05. Chưa thử Cloudinary thật, concurrency PostgreSQL thực tại T11. |
| Failed tests | T05 GREEN cuối 998 pass, 4 skip, 0 fail ở Order/Payment; typecheck và scoped lint exit 0. Backend 2941 pass, 184 skip, 0 fail sau tạo JWT key riêng local (Git ignore); lỗi fixture HG-99 đã sửa, 15/15 pass. Chi tiết tại [tracker](09-progress-tracker.md). |
| Blocking issues | Chủ feature cần duyệt BD-03 (quyền hủy trước/sau report, pending debit/refund) và BD-06 (kết quả Admin, quyền/ thời hạn dispute sau timeout). BD-01 giải ngân riêng ở phase tiền. |
| Exact next action | Đọc 03, 06, 07 và prompt Phase 3. Ghi phê duyệt BD-03/06 rồi viết RED T06 cho C, timeout 30 phút, disposition và tranh chấp/race. Chưa chốt thì dừng. Giữ production off. |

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
