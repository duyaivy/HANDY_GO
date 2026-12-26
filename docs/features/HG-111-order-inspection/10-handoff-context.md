# HG-111 — Handoff context

**Mốc 2026-12-24.** Thư mục này là điểm phục hồi giữa các phiên. Dùng tracker cho chi tiết task, dùng file này cho hành động kế tiếp.

| Trường | Trạng thái |
| --- | --- |
| Current branch | `feature/HG-111_order_inspection`, theo dõi `origin/feature/HG-111_order_inspection`. |
| Base commit | `ed394804b2053ccdcafcdaf179fd5dfd9046d51e` |
| Latest relevant commit | T11 test code be7453b local, from a4c948c exact prior CI #497 green. |
| Current phase | Phase 6 T11 IN_PROGRESS; Phase 5 implementation COMPLETED and CI #497 green. |
| Completed | Phase 1; T01–T08 and T10 VERIFIED; T09 implementation COMPLETED, CI #497 green; native T11 suite and pricing verification passed. |
| In progress | New exact-head CI for real RabbitMQ Payment/Notification restart, required pricing, integration gates. TC01–32 matrix in [12-integration-evidence.md](12-integration-evidence.md). Device/Cloudinary and remaining stress/late-debit cases not verified. |
| Uncommitted changes | T11 tests committed; docs checkpoint commit next. Sync only feature branch/Draft PR #145 with identical trees. Keep original commits; no force push. |
| Pending migrations | T01–T07 verified PGlite; T07 migration Payment `20261224100000_add_inspection_financial_resolutions` deploy/status và legacy fixture đạt. T08 Order/Payment migrations `20261224103000_inspection_financial_projection` / `20261224103000_inspection_settlement_ready` deploy/status PGlite đạt. Chưa apply staging/production. |
| API/event contracts | [04](04-api-event-contracts.md): T04 report/ảnh/deadline/outbox; T05 POST inspection/decision A/B, decision audit, Extra Cost eligibility có inspectionDecisionId và success event có attemptId; canStartRepair lấy từ quyết định đã xác minh + payment. T06 C/timeout/hủy/appeal, internal resolution, order.cancelled additive và resolution_updated. T07 durable refund intent, Order verify+reserve, appeal adjustment, RefundsService reuse; T08 inspection-purpose claim, fee-only allocation, final financial projection; T10 reminder. |
| Approved business decisions | BD-01–09; quyền triển khai APPROVED. Xem [03](03-business-decisions.md). |
| Unresolved decisions | Không còn BD PENDING; release vẫn cần quyền staging/production. |
| Known bugs và conflicts | Feature OFF; native PostgreSQL real DB/HTTP 90/90 tests, pricing 2+1. Actual local RabbitMQ unavailable; new two tests on CI. No production access, real mobile device or Cloudinary. |
| Failed tests | None in final native suites; lint 0 errors/10 existing warnings, typecheck pass. Exact prior CI #497 green; new PR CI pending. |
| Blocking issues | New exact-head CI and remaining matrix limitations (real device/Cloudinary, specific stress/late-debit and underfunded ledger cases). No release before T12–14 and owner approval. |
| Exact next action | Verify exact latest PR CI, inspect Payment RabbitMQ and Notification restart and pricing job; fix true failures within T11, update evidence. If successful, report remaining blockers; T12 only after owner direction and gate. Keep production flag OFF, no merge/deploy. |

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


## T11 checkpoint — 2026-12-24

- Starting head a4c948c, CI #497 green. T11 test commit be7453b; native PostgreSQL 16.14/6 databases, real HTTP + actual ledgers, 90/90 native Payment tests, 2/2 Catalog/Order pricing, 1/1 Bidding/Catalog/Order pricing SQL, typecheck/lint pass. Read [12-integration-evidence.md](12-integration-evidence.md) for evidence and remaining limitations.
- New Payment/Notification real RabbitMQ service-stop/restart cases collected locally but not executed; CI expected to exercise them. Verify the new exact head before declaring T11 status; no release or phase advancement based on local mocks. Device/Cloudinary and specific remaining cases still open.

### CI #498 retry checkpoint, 2026-12-24

Latest exact head `27b8d43` had failed CI despite all 103 Payment integration assertions passing (unhandled AMQP consume/close rejection). Mobile, Web, Tracking and pricing passed. Repair fixture: confirm consumer registration and durable queued message during outage, then restart. T12 mixed-version unit 57/57, docs activation and recovery switches; T11 still IN_PROGRESS pending new exact CI including Notification TC25. T12 regression, T13 self-check and T14 release preparation continue; real device/Cloudinary/staging and independent reviewer remain separate gates. Feature OFF; no merge/deploy.

### Final-phase self-review checkpoint

CI #499 at `24088821` is GREEN: 103/103 real Payment/Wallet/Order, 262/262 Notification, 3013 ordinary backend tests, Mobile 1291/1291, Web 327/327, Tracking 3+20, pricing 2+1. T11 matrix complete with external/device blockers. T12 regression completed at #499; final self-review identified cancellation payload mismatch and missing current inspection report confirmation. Fix includes old alias, canonical Mobile reason, trusted gateway, exact report ID under row lock, safe 409 with refresh. Final focused Backend 144/144, native 90/90 + pricing 2+1, Mobile 63/63, typecheck/scoped lint passed. See [review and handoff](13-review-and-handoff.md). Final new CI required; T14 staging/release blocked. No production action.


### HG-106 integration requested 21:01 VN

The owner requested rebasing the original offline-first branch onto HG-111 and re-running the complete combined flow. See [14-offline-hg106-integration.md](14-offline-hg106-integration.md). Rebased 17 commits from `2343ac23` on `7c9273b`, resolved booking, order read/access and wallet conflicts; original refactor branch preserved. Added inspection fresh-state guard and fixed HG64 direct test trusted header following CI #500 (Backend/Mobile/Web pass, Tracking failed). Combined tests and exact final CI required. Offline summaries intentionally exclude private report/fees; all inspection mutations and debit require live verified session. New native build required for offline modules; no production activation.
