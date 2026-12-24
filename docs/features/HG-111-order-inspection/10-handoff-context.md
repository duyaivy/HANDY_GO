# HG-111 — Handoff context

**Mốc 2026-12-24.** Thư mục này là điểm phục hồi giữa các phiên. Dùng tracker cho chi tiết task, dùng file này cho hành động kế tiếp.

| Trường | Trạng thái |
| --- | --- |
| Current branch | `feature/HG-111_order_inspection`, theo dõi `origin/feature/HG-111_order_inspection`. |
| Base commit | `ed394804b2053ccdcafcdaf179fd5dfd9046d51e` |
| Latest relevant commit | `cc05b08cd1ac6d4e1357311856133c3db215f745` (T07 local), T08 `bed7cd60`, T06 `3044d803`, T05 `3d2de18f`, sau T04 `a8c84da7`, T03 `81a660b5`, T02 `e985f7c6`, T01 `87223e35`. |
| Current phase | Phase 4 BLOCKED; T07 VERIFIED, T08 ledger local native PostgreSQL GREEN, full transport CI pending. |
| Completed | Phase 1; T01–T07 VERIFIED. Xem [tracker](09-progress-tracker.md). |
| In progress | T08 native PostgreSQL 76/76 (HG99/HG111 5/5), pending transport CI. |
| Uncommitted changes | Không có sau commit checkpoint T08. Local history preserved; remote commits recreated via connector with identical trees. Draft PR #145 opened; remote checkpoint ee843d52 before alias/provider fix; sync new commits by connector with exact tree check. Local and remote SHA differ; do not force push or duplicate commits. |
| Pending migrations | T01–T07 verified PGlite; T07 migration Payment `20261224100000_add_inspection_financial_resolutions` deploy/status và legacy fixture đạt. T08 Order/Payment migrations `20261224103000_inspection_financial_projection` / `20261224103000_inspection_settlement_ready` deploy/status PGlite đạt. Chưa apply staging/production. |
| API/event contracts | [04](04-api-event-contracts.md): T04 report/ảnh/deadline/outbox; T05 POST inspection/decision A/B, decision audit, Extra Cost eligibility có inspectionDecisionId và success event có attemptId; canStartRepair lấy từ quyết định đã xác minh + payment. T06 C/timeout/hủy/appeal, internal resolution, order.cancelled additive và resolution_updated. T07 durable refund intent, Order verify+reserve, appeal adjustment, RefundsService reuse; T08 inspection-purpose claim, fee-only allocation, final financial projection; T10 reminder. |
| Approved business decisions | BD-01–09; quyền triển khai APPROVED. Xem [03](03-business-decisions.md). |
| Unresolved decisions | Không còn BD PENDING; release vẫn cần quyền staging/production. |
| Known bugs và conflicts | Feature giữ off. C/timeout ghi disposition; T07 intent/refund reserve; T08 schedules fee only after hold, no dispute and refund confirmed. Native PostgreSQL real ledger verified; RabbitMQ pending. Chưa thử Cloudinary thật, concurrency PostgreSQL thực tại T11. |
| Failed tests | T07 GREEN 1017 pass, 4 skip, 0 fail ở Order/Payment và 49/49 focused; migration deploy/status PGlite đạt; typecheck/lint exit 0, lint warning baseline. Chi tiết tại [tracker](09-progress-tracker.md). |
| Blocking issues | T08 BLOCKED on full CI: #493 failed integration collection (Cloudinary alias), fixed b368de7a, then real native DB exposed missing CatalogPricingClient fixture provider, fixed fe547889. Native PG16.14 migration Payment/Wallet/Order, 76/76 integration excluding RabbitMQ transport; 12 transport tests pending. Mobile baseline 426/426. Feature off. |
| Exact next action | Đọc 03, 04, 06, 07 và prompt Phase 4. Sync fix commits to Draft PR #145 with compare-tree verification, run CI and verify 88 integration tests including 12 RabbitMQ transport; review remaining TC22–24,27–32, only then mark VERIFIED T08. T09 Mobile trước; Web Admin/FE cuối cùng. Giữ production off; owner approved push đúng feature branch/Draft PR only; không merge/deploy. |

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
