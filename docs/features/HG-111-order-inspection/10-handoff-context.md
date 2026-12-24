# HG-111 — Handoff context

**Mốc 2026-12-24.** Thư mục này là điểm phục hồi giữa các phiên. Dùng tracker cho chi tiết task, dùng file này cho hành động kế tiếp.

| Trường | Trạng thái |
| --- | --- |
| Current branch | `feature/HG-111_order_inspection`, theo dõi `origin/feature/HG-111_order_inspection`. |
| Base commit | `ed394804b2053ccdcafcdaf179fd5dfd9046d51e` |
| Latest relevant commit | `cc05b08cd1ac6d4e1357311856133c3db215f745` (T07 local), T08 `bed7cd60`, T06 `3044d803`, T05 `3d2de18f`, sau T04 `a8c84da7`, T03 `81a660b5`, T02 `e985f7c6`, T01 `87223e35`. |
| Current phase | Phase 4 VERIFIED; T01–T08 VERIFIED; T09 Mobile checkpoint committed, T09 overall IN_PROGRESS. |
| Completed | Phase 1; T01–T08 VERIFIED. Xem [tracker](09-progress-tracker.md). |
| In progress | T09 Web/Admin pending; T10 checkpoint committed, real Notification CI pending; T08 real integration 88/88 CI #494, native 76/76 strengthened. |
| Uncommitted changes | Không có sau T10 commit c07225a4 và docs checkpoint. Local history preserved; remote commits recreated via connector with identical trees. Draft PR #145 opened; remote prior checkpoint f868c674 (Mobile CI GREEN), local 3e8d1dd0 same tree; sync T10 c07225a4 plus docs via connector with exact tree checks. Local and remote SHA differ; do not force push or duplicate commits. |
| Pending migrations | T01–T07 verified PGlite; T07 migration Payment `20261224100000_add_inspection_financial_resolutions` deploy/status và legacy fixture đạt. T08 Order/Payment migrations `20261224103000_inspection_financial_projection` / `20261224103000_inspection_settlement_ready` deploy/status PGlite đạt. Chưa apply staging/production. |
| API/event contracts | [04](04-api-event-contracts.md): T04 report/ảnh/deadline/outbox; T05 POST inspection/decision A/B, decision audit, Extra Cost eligibility có inspectionDecisionId và success event có attemptId; canStartRepair lấy từ quyết định đã xác minh + payment. T06 C/timeout/hủy/appeal, internal resolution, order.cancelled additive và resolution_updated. T07 durable refund intent, Order verify+reserve, appeal adjustment, RefundsService reuse; T08 inspection-purpose claim, fee-only allocation, final financial projection; T10 reminder. |
| Approved business decisions | BD-01–09; quyền triển khai APPROVED. Xem [03](03-business-decisions.md). |
| Unresolved decisions | Không còn BD PENDING; release vẫn cần quyền staging/production. |
| Known bugs và conflicts | Feature giữ off. C/timeout ghi disposition; T07 intent/refund reserve; T08 schedules fee only after hold, no dispute and refund confirmed. Native PostgreSQL ledger and RabbitMQ verified. Chưa thử Cloudinary thật, concurrency PostgreSQL thực tại T11. |
| Failed tests | T07 GREEN 1017 pass, 4 skip, 0 fail ở Order/Payment và 49/49 focused; migration deploy/status PGlite đạt; typecheck/lint exit 0, lint warning baseline. Chi tiết tại [tracker](09-progress-tracker.md). |
| Blocking issues | T08 VERIFIED CI #494 Backend CI success: 88/88 payment integration, 2995 pass / 155 skip unit, migrations/build pass. Native PG16.14 strengthened test 76/76. Mobile baseline 426/426. T11–T14 broader gates remain, feature off. |
| Exact next action | Đọc 03, 04, 06, 07 và prompt Phase 4. Read Phase 5 prompt and 04 contracts; T09 Mobile checkpoint eb68dece (441/441 regression + 26/26 follow-up). T10 Notification code committed; wait for real Notification PostgreSQL/RabbitMQ CI and review, then T09 Web Admin/FE last; finish native device/CI/T11 matrix. Commit each coherent scope; sync exact trees to Draft PR #145. Giữ production off; owner approved push đúng feature branch/Draft PR only; không merge/deploy. |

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

## T09 Mobile checkpoint

Commit `eb68dece`; Mobile 41 suites 441/441, focused follow-up worker/panel 26/26. Checkout zero fee + stale terms, pricing floor, worker gate, verified photos/retry, A/B/C, linked extra payment, pending finance and dispute entry implemented. No real device/Cloudinary E2E yet. T10 Notification next; do not mark T09 VERIFIED until Web/Admin and UI gates. CI #494 all jobs required GREEN; keep flag off, no merge/deploy.

## T10 checkpoint — stop requested by owner

- Local commit `c07225a4` T10; new Order migration `20261224150000_inspection_reminder_outbox`; real native PostgreSQL 77/77 integration, 1201 pass/88 skip regression, follow-up Notification 177 pass/84 skip, typecheck/lint exit 0 (baseline warnings), rollback 283 run/2 skip. Real Notification RabbitMQ CI remains pending; PR CI now includes existing `pnpm run test:notification:events` isolated Compose script. No production Firebase or broker used.
- Resume: fetch exact feature branch / Draft PR #145, inspect latest CI and Notification integration logs. Do not repeat T10 code if green; mark T10 verified then implement remaining T09 Web/Admin last. T11–T14 and device E2E remain open. Feature OFF; no merge/deploy. User requested push and stop.
