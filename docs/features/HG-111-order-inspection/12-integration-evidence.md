# HG-111 — T11 integration evidence matrix

**Date:** 2026-12-24. **Baseline:** a4c948c8ca5fdb5e971cb8083d0e2faae91f83c3 ([PR CI #497](https://github.com/duyaivy/HANDY_GO/actions/runs/51593459607) success: Backend, Mobile, Frontend, Tracking and CI Gate; AI skipped). Draft PR #145. Feature OFF.

## Biên giới bằng chứng

- Native DB/HTTP: PostgreSQL 16.14 disposable; separate database + role for Payment, Wallet, Order, Catalog, Bidding, Notification; Prisma generation/migrations from repo. Local real HTTP for Order/Payment internal, Wallet, Catalog controller + guard/client. Order/Payment outboxes are drained through real persisted handlers manually (not RabbitMQ). External Cloudinary verification, Bidding source verifier and Catalog Redis/publisher mocked. Actual Cloudinary, real device and production not tested.
- CI #497: prior exact source head passed real RabbitMQ integration and Notification, pricing, Mobile/Frontend and Tracking. T11 new broker outage tests must run on exact new head; local machine has no Docker/RabbitMQ. Test collection is not a pass.
- Native final: 90/90 Payment/Wallet/Order tests, 9 suites (excluded only real RabbitMQ transport suite); 2/2 Order/Catalog pricing Vitest + 1/1 real pricing SQL. Lint 0 errors / 10 pre-existing warnings; typecheck pass. All fixture timestamps synthetic where required, no actual 24-hour wait or production side effects.
- Evidence is asserted by paymentId, immutable decisionId, unique refundId, Wallet transferId and deterministic refund/settlement operation IDs, balances and Order financial projection, not notification text. Random fixture IDs are disposable.

## TC01–TC32

| TC | Evidence | Remaining scope / limitation |
|---|---|---|
| 01 | Native A retain price; Order write, Payment/Wallet, start gate and normal settlement. | Cloudinary external stub, device pending. |
| 02 | Native B linked 40k extra, denied start until prepaid, then start and normal settlement. | Live Mobile device and full broker scenario pending. |
| 03 | Native insufficient Point, verified failure, start denied, customer can reject. | Retry success contract unit; device UX pending. |
| 04 | Native 300k/30k: refund 270k, credit 30k once, Wallet commit before Payment observes response. | Synthetic expiry. |
| 05 | Native 300k/50k: refund 250k, hold, credit 50k, platform fee 0; actual Wallet HTTP payout stop/restart. | Synthetic expiry. |
| 06 | Native 300k/70k: refund 230k, credit 70k once. | Synthetic expiry. |
| 07 | Native Catalog update 50k→70k after accept; actual HTTP, separate DB, Order/outbox snapshot remains 50k, stale ack rejected. Payment snapshot/refund verified in separate fixture. | One full device-to-ledger scenario remains for demo. |
| 08 | Native Catalog/Order below floor rejected; T02 Bidding submit/revise and proposal tests. | Full live Bidding source-verification not run locally. |
| 09 | T02/T03 unit exact-floor and zero-refund allocation; native persisted general floor test. | Exact fee-equals-total across all services not repeated. |
| 10 | Native actual cancel before report, refund full through Wallet outage/restart, worker 0. Unpaid cancel before Payment snapshot also covered. | No production traffic. |
| 11 | Native pre-repair admin fault dispute, full refund; post-cancel appeal refunds held fee only. | Real Admin UI E2E pending. |
| 12 | Native start denied before report/approval and before extra debit. | Role UI/device pending. |
| 13 | Native empty photos and unverified receipt rejected, no report persisted. T04 unit invalid description/reason. | Real Cloudinary/device upload pending. |
| 14 | Native wrong worker denied submit. | Real Gateway JWT/device not repeated. |
| 15 | Native wrong customer denied decision. | Real Gateway JWT/device not repeated. |
| 16 | Native duplicate report/decision same ID, one report/event. | CI #499 TC23 confirmed broker duplicate/restart. |
| 17 | Native actual PostgreSQL row lock: accept-original vs deadline worker exactly one outcome/event. | T05 unit different decisions; no claim all interleavings exhausted. |
| 18 | Native HG99 legacy upfront repair; CI #497 existing legacy cash/pricing tests. | Older app compatibility remains T12/device. |
| 19 | Native fee increased before accept prevents stale quote; no Order written, later acceptance freezes fee. | Bidding source verifier mocked. |
| 20 | Native missing/stale ack denied, zero attempts/Wallet unchanged; exact ack proceeds. | Device UI pending. |
| 21 | Native same event/new event ID and concurrent refund retries yield one refund/transfer. | CI #499 TC23 pass. |
| 22 | Native one worker credit after appeal window and no credit for zero fee; actual payout recovery. | CI #499 Payment transport pass. |
| 23 | New test: stop durable Payment RabbitMQ consumer, actual Order cancellation/outbox commit, publish while down, restart and verify one refund/final projection. | CI #499 Payment integration 103/103, TC23 passed. Local broker unavailable. |
| 24 | Native actual Wallet HTTP stopped during refund and during fee-only settlement; restart reconciles, no early pay. | No production experiment. |
| 25 | Prior CI #497 real RabbitMQ Notification dedup/retry; new test closes Notification app while broker queues inspection report, recreates app and expects one intended delivery. | CI #499 Notification integration 262/262 including restart; no FCM/device receipt. |
| 26 | Native cancellation before order.created durable retry then no debit; stale failed/success events cannot downgrade paid or resurrect refunded. | Not exhaustive network interleavings. |
| 27 | Native concurrent duplicate refund, frozen settlement while held, real Wallet advisory-lock fence regression; T07/T08 generic refund/claim unit. | Distinct generic refund versus inspection payout under load remains follow-up. |
| 28 | Native unique refund/settlement operation, verified transfer and financial breakdown/balance. | Stage demo evidence still needed. |
| 29 | Native fee 0 refunds all, no worker payout; allocation unit rejects insufficient/conflicting escrow and real generic funding tests. | HG111-specific corrupted underfunded ledger scenario not repeated on real DB. |
| 30 | Native A and B complete repair, normal 10% commission on accepted total; no separate inspection credit. | Real app E2E pending. |
| 31 | Native Wallet committed refund before Payment sees reply, same operation recovered; actual payout service outage and restart. | Missing ACK simulated at boundary, not claimed packet-level proof. |
| 32 | Native paid linked extra 40k → cancel before repair → refund 290k from 340k, retain 50k; no duplicate. T07/T08 prior refund and late debit compensation tests. | Separate HG111 actual late debit after cancel/prior independent refunds remains unverified. |

## Required next

CI #499 confirmed both RabbitMQ outage/restart integration suites and required pricing. T11 matrix is complete with explicit limitations. Real device and Cloudinary require authorized sandbox/device credentials; do not use production. T12 regression and T13 self-review follow; staging/release remain separate gates.

### CI #498 result and retry gate

Exact head `27b8d43c47ee4fbdd6b1d25ea7a24741c75ce201`: [Backend CI](https://github.com/duyaivy/HANDY_GO/actions/runs/51597118216/job/159476604410) unit 3010 passed / 166 skipped, required pricing 2/2 + SQL 1/1. Payment/Wallet/Order 103/103 assertions passed including TC23, but Vitest reported an unhandled AMQP "Channel ended, no reply will be forthcoming" error. This is a **failed** required integration job, not a green gate. Notification restart and Backend build skipped. Frontend, Mobile and HG64 Tracking succeeded. The retry fixture waits for broker-confirmed consumer registration before close, asserts zero consumers during outage and backlog after publish, and checks a registered consumer after restart. No production logic changed, no error suppressed; exact new CI is required.


### CI #499 — confirmed on head `24088821c4557ff0bda805ac0231351d0e198f13`

[CI #499](https://github.com/duyaivy/HANDY_GO/actions/runs/51598388866) passed all applicable jobs. [Backend](https://github.com/duyaivy/HANDY_GO/actions/runs/51598388866/job/159480886392): 3013 pass / 166 skip in ordinary suite, required pricing 2/2 + SQL 1/1, Payment/Wallet/Order **103/103** (10 suites, TC23 explicitly passed; no unhandled close error), Notification **262/262** (26 suites including new TC25), migration validators, rollback, lint, typecheck, build pass. Mobile 1291/1291, Web 327/327, real HG64 Tracking 3/3 + Mobile contracts 20/20. CI Gate passed, AI skipped (outside scope). This is isolated CI, not developer device, Cloudinary or production verification. T11 acceptance matrix covers 32 cases with evidence or specific remaining blockers.
