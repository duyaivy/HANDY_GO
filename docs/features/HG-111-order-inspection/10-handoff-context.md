# HG-111 — Handoff context

**Mốc 2026-12-24.** Thư mục này là điểm phục hồi giữa các phiên. Dùng tracker cho chi tiết task, dùng file này cho hành động kế tiếp.

| Trường | Trạng thái |
| --- | --- |
| Current branch | `feature/HG-111_order_inspection`, theo dõi `origin/feature/HG-111_order_inspection`. |
| Base commit | `ed394804b2053ccdcafcdaf179fd5dfd9046d51e` |
| Latest relevant commit | T09 Web/Admin code `7dd8a75a` local; exact starting head `af217e7a` (T10 verified CI #496); previous T09 Mobile `eb68dece`. |
| Current phase | Phase 5 implementation complete locally; T09 COMPLETED, T10 VERIFIED, exact new head CI pending; device E2E to T11. |
| Completed | Phase 1; T01–T08 and T10 VERIFIED, T09 code + local suites COMPLETED. See [tracker](09-progress-tracker.md). |
| In progress | Verify exact-head Web/Admin CI and complete T09 acceptance via real device/Cloudinary in T11. |
| Uncommitted changes | Code committed locally; docs checkpoint next commit. Sync only feature branch to Draft PR #145, no force, no merge/deploy. |
| Pending migrations | T01–T07 verified PGlite; T07 migration Payment `20261224100000_add_inspection_financial_resolutions` deploy/status và legacy fixture đạt. T08 Order/Payment migrations `20261224103000_inspection_financial_projection` / `20261224103000_inspection_settlement_ready` deploy/status PGlite đạt. Chưa apply staging/production. |
| API/event contracts | [04](04-api-event-contracts.md): T04 report/ảnh/deadline/outbox; T05 POST inspection/decision A/B, decision audit, Extra Cost eligibility có inspectionDecisionId và success event có attemptId; canStartRepair lấy từ quyết định đã xác minh + payment. T06 C/timeout/hủy/appeal, internal resolution, order.cancelled additive và resolution_updated. T07 durable refund intent, Order verify+reserve, appeal adjustment, RefundsService reuse; T08 inspection-purpose claim, fee-only allocation, final financial projection; T10 reminder. |
| Approved business decisions | BD-01–09; quyền triển khai APPROVED. Xem [03](03-business-decisions.md). |
| Unresolved decisions | Không còn BD PENDING; release vẫn cần quyền staging/production. |
| Known bugs và conflicts | Feature off. Frontend Node 24 baseline AbortSignal mismatch; use Node 20 as CI. No new blocking code issue identified in self-review; independent CR at T13. Cloudinary and device E2E, broader concurrency/outage matrix at T11. |
| Failed tests | Exact prior CI #496 green. Web final 327/327, 34 suites; TypeScript, lint (62 baseline warnings), build pass on Node 20. Initial RED/test selector failures resolved. |
| Blocking issues | Await new exact-head PR CI; T11 real device/Cloudinary and broader integration gates; no release until T12–T14 and owner approval. |
| Exact next action | Fetch latest Draft PR #145 and confirm exact-head CI, do not redo T10 or Web implementation if green. Read prompt Phase 6 and testing plan; set up isolated stack, run T11 matrix/device/Cloudinary. Keep flag OFF; do not merge/deploy/force push. |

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


## T09 Web/Admin checkpoint — 2026-12-24

- `7dd8a75a` local: service inspection fee and Admin order/dispute inspection view plus resolution dispositions. Local Linux Node 20.20.2, npm lockfile; full 327/327 (34 suites) vs baseline 302/302, typecheck/lint/build pass. No Backend or Mobile source change. [Tracker](09-progress-tracker.md) records scope, RED/GREEN and limits.
- CI #496 already verified T10 at prior `af217e7a`; do not repeat. New Draft PR #145 checkpoint will trigger PR CI; verify latest exact SHA before continuing. Device/Cloudinary, real multi-service integration, regression, independent review and release gates remain T11–T14. Do not claim staging or production readiness.
