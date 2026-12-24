# HG-111 — Handoff context

**Mốc 2026-12-24.** Thư mục này là điểm phục hồi giữa các phiên. Dùng tracker cho chi tiết task, dùng file này cho hành động kế tiếp.

| Trường | Trạng thái |
| --- | --- |
| Current branch | `feature/HG-111_order_inspection`, theo dõi `origin/feature/HG-111_order_inspection`. |
| Base commit | `ed394804b2053ccdcafcdaf179fd5dfd9046d51e` |
| Latest relevant commit | `3044d803a2b86649e3cd534b085299a3847018e0` (T06 local), T05 `3d2de18f`, sau T04 `a8c84da7`, T03 `81a660b5`, T02 `e985f7c6`, T01 `87223e35`. |
| Current phase | Phase 3 VERIFIED; T07 NOT_STARTED. |
| Completed | Phase 1; T01–T06 VERIFIED. Xem [tracker](09-progress-tracker.md). |
| In progress | Không có task đang chạy. |
| Uncommitted changes | Không có sau commit checkpoint T06. Local branch ahead origin, chưa push. |
| Pending migrations | T01–T06 verified PGlite; T06 migration Order `20261224093000_add_inspection_resolution` deploy/status và legacy fixture đạt. Chưa apply staging/production. |
| API/event contracts | [04](04-api-event-contracts.md): T04 report/ảnh/deadline/outbox; T05 POST inspection/decision A/B, decision audit, Extra Cost eligibility có inspectionDecisionId và success event có attemptId; canStartRepair lấy từ quyết định đã xác minh + payment. T06 C/timeout/hủy/appeal, internal resolution, order.cancelled additive và resolution_updated. T07–T08 tài chính; T10 reminder. |
| Approved business decisions | BD-01–09; quyền triển khai APPROVED. Xem [03](03-business-decisions.md). |
| Unresolved decisions | Không còn BD PENDING; release vẫn cần quyền staging/production. |
| Known bugs và conflicts | Feature giữ off. C/timeout ghi disposition; Payment fail closed để không tự hoàn 100% cho inspection, chờ T07–T08. Chưa thử Cloudinary thật, concurrency PostgreSQL thực tại T11. |
| Failed tests | T06 GREEN cuối 1009 pass, 4 skip, 0 fail ở Order/Payment; migration deploy/status PGlite đạt; typecheck/lint exit 0, lint warning baseline. Chi tiết tại [tracker](09-progress-tracker.md). |
| Blocking issues | T08/T11 cần kiểm ledger/recovery thực; không bật feature khi thiếu. |
| Exact next action | Đọc 03, 04, 06, 07 và prompt Phase 4. T07 refund intent: verify Order internal resolution, phân biệt no-fee/valid-fee, reserve từ escrow, handle appeal cùng ID, pending/unknown không tự biến thành thất bại. T08 claim/settlement khi qua 24h không dispute hoặc Admin xử lý. Sau backend triển khai Mobile, Web Admin/FE cuối cùng theo chủ feature. Giữ production off. |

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
