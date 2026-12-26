# HG-111 — Self-review, regression and handoff

**Review base:** `ed394804b2053ccdcafcdaf179fd5dfd9046d51e` (main). **Verified previous head:** `24088821c4557ff0bda805ac0231351d0e198f13`, [CI #499](https://github.com/duyaivy/HANDY_GO/actions/runs/51598388866) GREEN. Final cancellation safety delta is in the subsequent conventional commit; verify its own exact-head CI. Review is self-review, not an independent approval.

## Findings and disposition

| Severity | Finding | Change and verification | Owner/status |
| --- | --- | --- | --- |
| P2 | Historical Mobile cancellation sends `cancelReason`, whereas Order's DTO requires `reason`. Old payload can fail HTTP validation. | Accept alias at DTO boundary; new Mobile sends canonical field. DTO tests and actual HTTP tests accept both, reject invalid reason/report ID; no relaxation of role checks. | Order/Mobile — fixed, final CI pending |
| P2 | Generic cancel after report could retain fee without an explicit current-report confirmation, including stale Mobile view opened before report arrives. | Customer detail shows immutable fee and confirms report ID; server checks ID under the same locked transaction; stale/missing ID returns 409 before state/outbox writes. Separate cancellation dialog gets safe, actionable detail instruction. Trusted Gateway required for cancel. TC32 paid linked extra still refunds exactly the repair portion. | Order/Mobile — fixed, final CI pending |
| P2 test-gate | Closing newly started Nest RMQ consumer before consume-ok caused unhandled channel rejection despite 103 passing assertions. | Wait for registered consumer before close, broker verifies offline/backlog/restarted. No ignored errors. #499 Payment 103/103 and Notification 262/262. | Test owner — resolved |
| P3 | Direct media-provider verification inside transaction may affect latency/pool budget; staging with real Cloudinary and realistic concurrent activity pending. | Provider call bounded; lock preserves report/decision consistency, retry remains possible. Measure staging latency, no premature rollout. | Order/SRE — follow-up |
| Release gate | Full old/new Mobile compatibility after activation, real Cloudinary, staging, independent review, and residual cases in matrix not executed. | Keep activation OFF. Real old apps cannot acknowledge inspection-enabled contracts; ensure update readiness before activation. | Feature owner/tester — blocked |

Self-check compared authorization on added endpoints, snapshot/floor, linked extra-cost attempt, deadline vs decision under row lock, dispute hold under Order settlement claim, refund/settlement ledger conservation, idempotency/replay, consumer dedupe, additive schema and rollback. No identified additional P1/P2 in inspected scope; not a proof of absence of bugs. Independent reviewer still needed for formal release gate.

## Commands / evidence

- Backend final clean local full suite: **2990 pass / 195 skip, zero failures**, full typecheck/lint pass (10 baseline warnings); previous clean local 2984/195; #499 full 3013 pass / 166 skip (isolated PG suites available), 103/103 Payment integration, 262/262 Notification, pricing 2/2 plus SQL 1/1.
- Final fix: `pnpm exec vitest run apps/order-service/src/orders/orders.controller.spec.ts apps/order-service/src/orders/dto/cancel-order.dto.spec.ts apps/order-service/src/orders/order-inspection-decision.spec.ts apps/order-service/src/orders/orders.service.spec.ts` **144/144**. HTTP uses Nest ValidationPipe with transform/whitelist/forbidNonWhitelisted and trusted gateway mock; actual service-level test checks no mutation on stale report.
- Final native PostgreSQL 16.14 disposable HTTP/ledger `pnpm exec vitest run --config vitest.config.payment-integration.ts --exclude '**/cross-service-transport.int-spec.ts'` **90/90**, pricing **2/2 + 1/1**. No real broker locally; #499 prior head checked real broker.
- Mobile: full local 1293/1293 during work, final targeted API/detail/cancel dialog/error map **63/63**; strict tsc + changed-file ESLint pass. Prior CI #499 1291/1291. Mocked HTTP UI tests, not on-device. First new UI test needed to wait for actual fetched report instead of placeholder cancel button; rerun all four suites passed.
- Web: previous CI #499 **327/327**, lint/build pass. Local concurrent regression had two 5s timeouts in unchanged review-management suite, isolated rerun **39/39**, tsc/lint/build pass. No Web code changes in final fix.
- Order/Bidding local mock-service E2E 34/34 (two suites). Initial collection failed missing Cloudinary alias; fixed config. One historical test expected 400 for repeated status parameters despite existing DTO expressly supporting them, confirmed unchanged baseline DTO/test; aligned test with existing documented contract, no query behavior change. Direct cancellation tests provide trusted Gateway header.
- Tracking: CI #499 actual HG64 Compose 3/3 and 20/20 Mobile contracts.
- Release validators: local `python3 -m unittest discover -s deploy/production/tests -v`: 283 run, 2 skipped; production config passed. Compose validator requires Docker, passed in #499 CI (not local). 11 additive migrations, all feature data nullable/independent of legacy.
- `git diff --check` against main and current delta. No secrets, generated keys, production DB or deployment.

## Handoff

Keep PR #145 draft until latest exact-head CI and remaining review/acceptance gates are settled. Use [TC matrix](12-integration-evidence.md) for remaining specific cases, [tracker](09-progress-tracker.md) for state, [rollback/demo runbook](08-deployment-rollback.md) for staged verification. Deploy/activation requires separate owner approval. No force push, merge, release deployment, production migrations or activation performed.
