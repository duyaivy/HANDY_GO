# HG-111 — Handoff context

**Mốc 2026-12-24.** Thư mục này là điểm phục hồi giữa các phiên. Dùng tracker cho chi tiết task, dùng file này cho hành động kế tiếp.

| Trường | Trạng thái |
| --- | --- |
| Current branch | `feature/HG-111_order_inspection`, theo dõi `origin/feature/HG-111_order_inspection`. |
| Base commit | `ed394804b2053ccdcafcdaf179fd5dfd9046d51e` |
| Latest relevant commit | `cc05b08cd1ac6d4e1357311856133c3db215f745` (T07 local), T06 `3044d803`, T05 `3d2de18f`, sau T04 `a8c84da7`, T03 `81a660b5`, T02 `e985f7c6`, T01 `87223e35`. |
| Current phase | Phase 4; T07 VERIFIED, T08 NOT_STARTED. |
| Completed | Phase 1; T01–T07 VERIFIED. Xem [tracker](09-progress-tracker.md). |
| In progress | Không có task đang chạy. |
| Uncommitted changes | Không có sau commit checkpoint T07. Local branch ahead origin, chưa push. |
| Pending migrations | T01–T07 verified PGlite; T07 migration Payment `20261224100000_add_inspection_financial_resolutions` deploy/status và legacy fixture đạt. Chưa apply staging/production. |
| API/event contracts | [04](04-api-event-contracts.md): T04 report/ảnh/deadline/outbox; T05 POST inspection/decision A/B, decision audit, Extra Cost eligibility có inspectionDecisionId và success event có attemptId; canStartRepair lấy từ quyết định đã xác minh + payment. T06 C/timeout/hủy/appeal, internal resolution, order.cancelled additive và resolution_updated. T07 durable refund intent, Order verify+reserve, appeal adjustment, RefundsService reuse; T08 settlement/financial projection, T10 reminder. |
| Approved business decisions | BD-01–09; quyền triển khai APPROVED. Xem [03](03-business-decisions.md). |
| Unresolved decisions | Không còn BD PENDING; release vẫn cần quyền staging/production. |
| Known bugs và conflicts | Feature giữ off. C/timeout ghi disposition; T07 có intent/refund reserve, giữ settlement frozen tới T08. Chưa thử Cloudinary thật, concurrency PostgreSQL thực tại T11. |
| Failed tests | T07 GREEN 1017 pass, 4 skip, 0 fail ở Order/Payment và 49/49 focused; migration deploy/status PGlite đạt; typecheck/lint exit 0, lint warning baseline. Chi tiết tại [tracker](09-progress-tracker.md). |
| Blocking issues | T08/T11 cần kiểm ledger/recovery thực; không bật feature khi thiếu. |
| Exact next action | Đọc 03, 04, 06, 07 và prompt Phase 4. T08 claim/settlement khi qua 24h không dispute hoặc Admin xử lý. Sau backend triển khai Mobile, Web Admin/FE cuối cùng theo chủ feature. Giữ production off. |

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
