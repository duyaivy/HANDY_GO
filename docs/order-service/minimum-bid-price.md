# Minimum bid price and commission integrity

## Pricing lifecycle

| Field | Meaning |
| --- | --- |
| `basePriceMin` | Catalog’s mandatory transaction floor, in whole VND |
| `basePriceMax` | Catalog’s upper reference for pricing estimates |
| `aiRefPriceMin`, `aiRefPriceMax` | Advisory reference prices on a Service Request |
| `minimumBidPriceSnapshot` | Immutable copy of the Catalog minimum at publication |

Catalog stores the two existing bounds. Publishing a draft reads the current service directly from Catalog through the internal-secret-protected `GET /api/v1/internal/services/{id}/pricing`. The lookup bypasses Catalog caches and uses a three-second timeout. Order validates both bounds and service availability. Under the request lock, it checks that the service still matches the lookup and writes the snapshot, the published state, and the outbox event in one transaction. If the service changes during publication, the client receives `409` and can retry. The Catalog read determines which range applies when a pricing edit overlaps publication.

A draft can change services and the advisory estimate can be refreshed. Publishing an already-published request is invalid. To publish again, create a new draft and publish it against the current Catalog range. Admin updates leave existing snapshots in place.

Bidding obtains the snapshot from Order’s internal eligibility endpoint. Both submission and revision validate against that floor before writing a bid, revision, or outbox event. Revision keeps the existing Bidding round deadline, including anti-sniping extensions. The Order Service checks agreed prices on initial and revised proposals from both bids and recommendations. Acceptance checks the stored proposal and revalidates the source bid for requests with a floor before materializing the official Order. It keeps the existing request and proposal lock order. The applicable technical maximum is `9,999,999,999` VND, which fits the existing monetary columns. For a 150,000 VND floor, bids of 150,000, 180,000 and 500,000 VND qualify even when the AI range is 200,000–350,000 VND and the Catalog maximum is 450,000 VND.

Payment creates its settlement snapshot and calculates commission from `order.created.agreedPrice`, then verifies the persisted amount with Order at checkout. A client’s `expectedAmount` is an equality check. The Order Service has one materialization path and no operation that lowers the official agreed price after creation. Dispute and refund amounts follow their existing refund rules. Wallet settlement and idempotency continue to use the official Payment snapshot and ledger operations.

Worker Mobile reads the authorized request detail, shows the mandatory floor and AI guidance, and validates before submitting or revising. Chat and customer candidate selection also use the request floor. A rejected Mobile mutation can refresh the request and display the server’s floor. Legacy requests may omit the floor during a rolling app upgrade, or return `null` explicitly.

## Legacy requests and database migration

Order migration `20261129000000_add_service_request_minimum_bid_price` adds nullable `order_service.service_requests.minimum_bid_price_snapshot DECIMAL(12,2)`. Its `NOT VALID` check constraint enforces whole VND in the supported range for new values without scanning historical rows. Existing application versions can continue reading and writing the table during rollout. There is no Catalog schema migration or automatic data job.

Published requests without a snapshot keep the pre-rollout bid minimum of 1,000 VND (`LEGACY_MINIMUM_BID`) and their existing negotiated proposal terms. Valid historical whole-VND agreements (`> 0` and `<= 9,999,999,999` VND) retain their persisted `agreedPrice` on proposal acceptance; for legacy bid-sourced proposals, Bidding verification still checks bid provenance and eligibility while accepting the persisted whole-VND proposal amount. The Catalog seed can write directly to the database, so Catalog outbox history cannot certify the publication-time price, and AI reference prices cannot establish that price either. Historical snapshots are never fabricated from current Catalog prices: the legacy report records current values and below-floor counts for manual review (`historicallyVerified: false`) and rejects `--apply`. Confirmed and completed transactions retain their stored amounts. For a fresh negotiation under the new policy, close the old request through its existing state transition and publish a new draft.

The additive Order migration is included in the production migration inventory (`backend/deploy/production/database_plan.py` and `services.json`), and a normal release runs with `run_migrations=true` on VPS2. `backend/deploy/production/orchestrate.py` deploys `ROLES = ('vps4', 'vps3', 'vps2', 'vps1')` serially, rolling out Catalog on VPS3 before Order and Bidding on VPS2. On VPS2 during a migration release, `backend/deploy/production/host.py` stops VPS2 service containers before applying migrations (`order`, `bidding`, `matching`, `tracking`) and starts all updated services together from the same `app_image`, avoiding mixed Order/Bidding version skew; Bidding also rejects a missing or malformed internal snapshot field (`null` explicitly identifies a legacy request). Mobile rolling upgrades treat omitted or `null` snapshots as legacy requests. Catalog network or authorization failures return `503 SERVICE_UNAVAILABLE`, and an inactive/missing service or invalid Catalog range returns `400 CATALOG_PRICE_UNAVAILABLE`.

Because `20261129000000_add_service_request_minimum_bid_price` changes `manifest.migration_hash`, automatic host rollback (`host.py:rollback_migrations_compatible`) and `orchestrate.py --rollback-release` fail closed (`MANUAL_INTERVENTION_REQUIRED` / manual compatibility review) once VPS2 reaches `touched=true`. At the database layer, adding the nullable `minimum_bid_price_snapshot` column with a `NOT VALID` constraint is backward-compatible with the previous application binary. If an operator manually restores the previous release after compatibility review, do not drop the column or run `migrate down` / `down -v`; note that requests already published with a snapshot lose snapshot enforcement while reverted to the previous Order/Bidding code.

## Web Admin integration

Use the API Gateway origin and the existing Catalog routes. `Authorization: Bearer <access-token>` is required for writes. The regular admin role has the corresponding `catalog:create` and `catalog:update` permissions. The read routes are public and can also be called from an authenticated Admin session.

| Method and route | Access | Pricing contract |
| --- | --- | --- |
| `GET /api/v1/services` | Public | Paginated service items with both bounds. Supports `categoryId`, `isActive`, `search`, `page`, `limit`. |
| `GET /api/v1/services/{id}` | Public | A service with its pricing and category. |
| `POST /api/v1/services` | `catalog:create` | `categoryId`, `name`, and both bounds for an active service. An inactive service can omit both. Defaults to active. |
| `PATCH /api/v1/services/{id}` | `catalog:update` | Send either or both prices. The final pair must be valid. Send both to repair a legacy service whose current pair is missing or invalid. |
| `PATCH /api/v1/services/{id}/status?isActive=true` | `catalog:update` | Activation requires a valid pair. |

Write prices as JSON numbers. Each supplied value must be a positive whole integer of at most `9999999999`. The minimum must be strictly lower than the maximum. Omit an unchanged field. The service combines a partial patch with the stored value and rejects stale concurrent pricing patches with `409`. Unrelated edits to legacy records still work. The API invalidates service and category Redis caches after a successful change and includes the bounds in the existing Catalog outbox event.

Sample `PATCH /api/v1/services/987e6543-e21b-42d3-a456-426614174000`

```json
{ "basePriceMin": 150000, "basePriceMax": 450000 }
```

Sample success envelope with the pricing fields and identifying service fields shown. Catalog’s Prisma decimals serialize as strings in service responses. Legacy values can be `null`.

```json
{
  "statusCode": 200,
  "message": "Cập nhật dịch vụ thành công",
  "data": {
    "id": "987e6543-e21b-42d3-a456-426614174000",
    "name": "Sửa máy lạnh",
    "isActive": true,
    "basePriceMin": "150000",
    "basePriceMax": "450000"
  }
}
```

Invalid field values produce `400 VALIDATION_ERROR` and `data.fieldErrors`. A missing or invalid combined pair can produce `400 INVALID_CATALOG_PRICE_RANGE`. Existing gateway authorization returns `401 UNAUTHORIZED` or `403 FORBIDDEN` as applicable. `404 NOT_FOUND` identifies a missing service or target category. On `409 CONFLICT` due to a concurrent update, reload the service and retry the edit.

The Service Request detail route `GET /api/v1/service-requests/{id}` returns `data.minimumBidPriceSnapshot` as a decimal string or `null` alongside the advisory AI bounds. Bid endpoints return `BID_PRICE_BELOW_MINIMUM` and proposal endpoints return `PROPOSAL_PRICE_BELOW_MINIMUM` for amounts below the floor. Proposal creation or acceptance can also return `BID_PRICE_BELOW_MINIMUM` if the source bid is under the floor. A bid rejection uses this error envelope.

```json
{
  "statusCode": 400,
  "code": "BID_PRICE_BELOW_MINIMUM",
  "message": "Mức báo giá không được thấp hơn giá tối thiểu của dịch vụ.",
  "data": { "minimumAllowedPrice": 150000 }
}
```

## Local scripts

Run these from `backend/` with Node 24, the repository’s dependencies, and a local PostgreSQL database migrated for Catalog, Order, and Bidding. The scripts use the relevant `DATABASE_URL_CATALOG`, `DATABASE_URL_ORDER`, or `DATABASE_URL_BIDDING`, falling back to `DATABASE_URL`. Catalog apply also needs `REDIS_URL`. The commands load `.env` if present.

```sh
pnpm run prisma:migrate:catalog
pnpm run prisma:migrate:order
pnpm run prisma:migrate:bidding
pnpm run seed:catalog:base-prices --dry-run
pnpm run seed:catalog:base-prices --apply
pnpm run seed:catalog:base-prices --dry-run
pnpm run backfill:order:minimum-prices --dry-run
```

The seed walks 100 services at a time. Dry-run is the default. Apply fills missing values only if the combined range is valid and both original bounds still match. The summary includes `inspected`, `updated`, `wouldUpdate`, `skipped`, and `invalid`. Rows requiring a manual fix are shown by service ID. Apply invalidates the Catalog Redis keys. If a Redis invalidation fails after some writes, repeat apply after Redis recovers to invalidate the keys and reconcile missing values.

The historical review defaults to dry-run and uses one connection per schema and 100 requests per batch. It counts valid stored snapshots, missing services, missing or invalid prices, bids and proposals below the current comparison floor, and active negotiations requiring manual review. JSON lines contain request and service IDs, state and counts. `historicallyVerified: false` distinguishes legacy estimates from verified snapshots. `--apply` exits before connecting. The report has no complete historical record to use as write authority. Keep its output in operator-only storage.

Run the scripts and Order concurrency tests using an empty disposable localhost database with a name ending in `_test` that already has the three migrations applied.

```sh
export PRICING_TEST_DATABASE_URL='postgresql://<local-user>:<local-password>@127.0.0.1:<port>/<name>_test'
node --test scripts/tests/minimum-prices.test.mjs
pnpm test apps/order-service/test/minimum-price-postgres.spec.ts
```

## Production execution

Use the ordinary [production workflow](../../backend/deploy/production/README.md) with `run_migrations=true` for this release. After a stable rollout, use its pinned migration image and `shared.env` on each host. The migration image inherits the build stage’s scripts, PostgreSQL driver and Redis client. Start from the `azureuser` deployment account or an account with the same Docker and bundle access. Run this setup on each VPS separately.

```bash
set -euo pipefail
umask 077
ROOT=/opt/handygo
RELEASE_ID=$(python3 -c 'import json; print(json.load(open("/opt/handygo/stable.json"))["release_id"])')
BUNDLE="$ROOT/releases/$RELEASE_ID"
MIGRATION_IMAGE=$(python3 -c 'import json, sys; print(json.load(open(sys.argv[1]))["migration_image"])' "$BUNDLE/manifest.json")
test -r "$BUNDLE/shared.env"
docker image inspect "$MIGRATION_IMAGE" >/dev/null || docker pull "$MIGRATION_IMAGE"
run_pricing() {
  docker run --rm --pull=never --memory=256m --pids-limit=64 \
    --cap-drop=ALL --security-opt=no-new-privileges \
    --env-file "$BUNDLE/shared.env" -e NODE_OPTIONS=--max-old-space-size=128 \
    "$MIGRATION_IMAGE" pnpm run "$@"
}
```

**VPS3, Catalog.** The deployed Catalog has already been seeded. Run the first command for verification. Apply is an explicit maintenance action for any reviewed missing values, followed by another dry-run. Invalid values should be corrected through the authorized Admin API.

```bash
run_pricing seed:catalog:base-prices --dry-run
run_pricing seed:catalog:base-prices --apply   # only when reviewed missing values require it
run_pricing seed:catalog:base-prices --dry-run
```

**VPS2, Order and Bidding.** Run the read-only snapshot review. Check the final summary for `existingSnapshots`, `manualReview`, `invalidPrices`, and the below-current-floor counts. Compare the protected reports over time. New publication increases `existingSnapshots`, and legacy requests leave `manualReview` as their selection windows close. VPS1 and VPS4 have no pricing script step.

```bash
run_pricing backfill:order:minimum-prices --dry-run > "$HOME/minimum-prices-$RELEASE_ID.jsonl"
tail -n 1 "$HOME/minimum-prices-$RELEASE_ID.jsonl"
```

## Production data readiness checklist

- [x] Catalog base-price seed already executed in production; existing prices are not overwritten automatically (`seed-catalog-base-prices.mjs` defaults to dry-run and skips non-null price pairs).
- [x] Additive Order migration (`20261129000000_add_service_request_minimum_bid_price`) is in the production migration inventory and verified idempotent without touching historical rows.
- [x] Historical request snapshots are never fabricated from current Catalog prices (`backfill-service-request-minimum-prices.mjs` defaults to `--dry-run` and exits on `--apply`).
- [ ] Deploy release on `release` branch with `run_migrations=true` (backup/PITR verified; `orchestrate.py` rolls out `vps3` Catalog before `vps2` Order + Bidding in the same release).
- [ ] Post-rollout on `vps3`: run `seed:catalog:base-prices --dry-run` to confirm zero unexpected missing/invalid Catalog prices.
- [ ] Post-rollout on `vps2`: run `backfill:order:minimum-prices --dry-run` into operator-only storage and review `manualReview`, `invalidPrices`, and below-current-floor counts.

## Known P3 follow-up: proposal acceptance lock scope

`OrdersService.acceptProposal` (`backend/apps/order-service/src/orders/orders.service.ts`) invokes `ProposalSourceVerifierService.verifyProposalSource` (Bidding HTTP GET with `AbortSignal.timeout(3000)`) inside `prisma.$transaction` (Prisma 7.10.0 default `maxWait: 2000` ms, `timeout: 5000` ms) while holding `FOR UPDATE` locks on `order_service.service_requests` and `order_service.booking_proposals` and pinning a pool connection (`DB_POOL_MAX=1`, `DB_POOL_TIMEOUT_MS=5000` in `backend/deploy/production/env/production.env.example`).

- **Lock safety and rollback**: Lock ordering (`service_requests` -> `booking_proposals`) matches `BookingProposalsService`, Bidding's eligibility endpoint does not call back into Order, Bidding timeouts/5xx fail closed with `503 SERVICE_UNAVAILABLE` and roll back cleanly, Prisma's `5000` ms timeout rolls back if exceeded, and post-verification `assertAcceptanceDeadlines` prevents accepting proposals that expire mid-call.
- **Concurrency trade-off**: Concurrent acceptance for the same `serviceRequestId` serializes safely and creates at most one Order, but holding the single production connection across up to `3000` ms of HTTP latency can queue concurrent `order-service` queries behind `DB_POOL_TIMEOUT_MS`.
- **Decision**: Keep the existing in-transaction verification to preserve TOCTOU protection and double-order guarantees; track a future follow-up to introduce a short-lived bid reservation/eligibility lease in Bidding Service (plus `DB_POOL_MAX_ORDER` / timeout budget review) before moving verification outside the DB lock.

## Change map

<details>
<summary>Catalog</summary>

- [src/services/dashboard-services.controller.ts](../../backend/apps/catalog-service/src/services/dashboard-services.controller.ts)
- [src/services/dashboard-services.spec.ts](../../backend/apps/catalog-service/src/services/dashboard-services.spec.ts)
- [src/services/dto/create-service.dto.ts](../../backend/apps/catalog-service/src/services/dto/create-service.dto.ts)
- [src/services/dto/service-response.dto.ts](../../backend/apps/catalog-service/src/services/dto/service-response.dto.ts)
- [src/services/dto/update-service.dto.ts](../../backend/apps/catalog-service/src/services/dto/update-service.dto.ts)
- [src/services/services.service.spec.ts](../../backend/apps/catalog-service/src/services/services.service.spec.ts)
- [src/services/services.service.ts](../../backend/apps/catalog-service/src/services/services.service.ts)
- [test/catalog-base-prices.spec.ts](../../backend/apps/catalog-service/test/catalog-base-prices.spec.ts)

</details>

<details>
<summary>Order</summary>

- [prisma/migrations/20261129000000_add_service_request_minimum_bid_price/migration.sql](../../backend/apps/order-service/prisma/migrations/20261129000000_add_service_request_minimum_bid_price/migration.sql)
- [prisma/schema.prisma](../../backend/apps/order-service/prisma/schema.prisma)
- [src/booking-proposals/booking-proposals.module.ts](../../backend/apps/order-service/src/booking-proposals/booking-proposals.module.ts)
- [src/booking-proposals/booking-proposals.service.spec.ts](../../backend/apps/order-service/src/booking-proposals/booking-proposals.service.spec.ts)
- [src/booking-proposals/booking-proposals.service.ts](../../backend/apps/order-service/src/booking-proposals/booking-proposals.service.ts)
- [src/booking-proposals/services/proposal-source-verifier.service.spec.ts](../../backend/apps/order-service/src/booking-proposals/services/proposal-source-verifier.service.spec.ts)
- [src/booking-proposals/services/proposal-source-verifier.service.ts](../../backend/apps/order-service/src/booking-proposals/services/proposal-source-verifier.service.ts)
- [src/common/constants/order-errors.ts](../../backend/apps/order-service/src/common/constants/order-errors.ts)
- [src/common/utils/assert-proposal-minimum.ts](../../backend/apps/order-service/src/common/utils/assert-proposal-minimum.ts)
- [src/internal/dto/bidding-eligibility-response.dto.ts](../../backend/apps/order-service/src/internal/dto/bidding-eligibility-response.dto.ts)
- [src/internal/internal-order.service.spec.ts](../../backend/apps/order-service/src/internal/internal-order.service.spec.ts)
- [src/internal/internal-order.service.ts](../../backend/apps/order-service/src/internal/internal-order.service.ts)
- [src/orders/orders.module.ts](../../backend/apps/order-service/src/orders/orders.module.ts)
- [src/orders/orders.service.spec.ts](../../backend/apps/order-service/src/orders/orders.service.spec.ts)
- [src/orders/orders.service.ts](../../backend/apps/order-service/src/orders/orders.service.ts)
- [src/service-requests/dto/service-request-dto.spec.ts](../../backend/apps/order-service/src/service-requests/dto/service-request-dto.spec.ts)
- [src/service-requests/dto/service-request-response.dto.ts](../../backend/apps/order-service/src/service-requests/dto/service-request-response.dto.ts)
- [src/service-requests/service-requests.module.ts](../../backend/apps/order-service/src/service-requests/service-requests.module.ts)
- [src/service-requests/service-requests.service.spec.ts](../../backend/apps/order-service/src/service-requests/service-requests.service.spec.ts)
- [src/service-requests/service-requests.service.ts](../../backend/apps/order-service/src/service-requests/service-requests.service.ts)
- [src/service-requests/services/catalog-pricing.client.spec.ts](../../backend/apps/order-service/src/service-requests/services/catalog-pricing.client.spec.ts)
- [src/service-requests/services/catalog-pricing.client.ts](../../backend/apps/order-service/src/service-requests/services/catalog-pricing.client.ts)
- [test/minimum-price-postgres.spec.ts](../../backend/apps/order-service/test/minimum-price-postgres.spec.ts)
- [test/order-concurrency.spec.ts](../../backend/apps/order-service/test/order-concurrency.spec.ts)

</details>

<details>
<summary>Bidding</summary>

- [src/bids/bids.service.spec.ts](../../backend/apps/bidding-service/src/bids/bids.service.spec.ts)
- [src/bids/bids.service.ts](../../backend/apps/bidding-service/src/bids/bids.service.ts)
- [src/bids/dto/revise-bid.dto.ts](../../backend/apps/bidding-service/src/bids/dto/revise-bid.dto.ts)
- [src/bids/dto/submit-bid.dto.ts](../../backend/apps/bidding-service/src/bids/dto/submit-bid.dto.ts)
- [src/bids/services/request-eligibility-verifier.service.spec.ts](../../backend/apps/bidding-service/src/bids/services/request-eligibility-verifier.service.spec.ts)
- [src/bids/services/request-eligibility-verifier.service.ts](../../backend/apps/bidding-service/src/bids/services/request-eligibility-verifier.service.ts)
- [test/bidding-review-verification.spec.ts](../../backend/apps/bidding-service/test/bidding-review-verification.spec.ts)
- [test/submit-bid-http-user-trust.spec.ts](../../backend/apps/bidding-service/test/submit-bid-http-user-trust.spec.ts)

</details>

<details>
<summary>Payment</summary>

- [src/payment-orders/payment-orders.service.spec.ts](../../backend/apps/payment-service/src/payment-orders/payment-orders.service.spec.ts)

</details>

<details>
<summary>Shared Backend</summary>

- [common/src/errors/app-error.ts](../../backend/libs/common/src/errors/app-error.ts)
- [common/src/index.ts](../../backend/libs/common/src/index.ts)
- [common/src/money/vnd.ts](../../backend/libs/common/src/money/vnd.ts)

</details>

<details>
<summary>Mobile</summary>

- [src/app/customer/booking/radar.tsx](../../mobile/src/app/customer/booking/radar.tsx)
- [src/features/bidding/__tests__/worker-chat-entry.test.tsx](../../mobile/src/features/bidding/__tests__/worker-chat-entry.test.tsx)
- [src/features/bidding/__tests__/worker-price-suggestions.test.tsx](../../mobile/src/features/bidding/__tests__/worker-price-suggestions.test.tsx)
- [src/features/bidding/components/worker-bid-modal.tsx](../../mobile/src/features/bidding/components/worker-bid-modal.tsx)
- [src/features/chat/__tests__/adjust-bid-modal.test.tsx](../../mobile/src/features/chat/__tests__/adjust-bid-modal.test.tsx)
- [src/features/chat/chat-deal-bar.tsx](../../mobile/src/features/chat/chat-deal-bar.tsx)
- [src/features/chat/components/adjust-bid-modal.tsx](../../mobile/src/features/chat/components/adjust-bid-modal.tsx)
- [src/features/orders/hooks/use-request-pricing.ts](../../mobile/src/features/orders/hooks/use-request-pricing.ts)
- [src/features/orders/types/order.types.ts](../../mobile/src/features/orders/types/order.types.ts)

</details>

<details>
<summary>Operations and documentation</summary>

- [.github/workflows/pr-ci.yml](../../.github/workflows/pr-ci.yml)
- [backend/deploy/production/tests/test_database_incident.py](../../backend/deploy/production/tests/test_database_incident.py)
- [backend/package.json](../../backend/package.json)
- [backend/scripts/backfill-service-request-minimum-prices.mjs](../../backend/scripts/backfill-service-request-minimum-prices.mjs)
- [backend/scripts/lib/pricing-db.mjs](../../backend/scripts/lib/pricing-db.mjs)
- [backend/scripts/seed-catalog-base-prices.mjs](../../backend/scripts/seed-catalog-base-prices.mjs)
- [backend/scripts/tests/minimum-prices.test.mjs](../../backend/scripts/tests/minimum-prices.test.mjs)
- [docs/order-service/minimum-bid-price.md](../../docs/order-service/minimum-bid-price.md)

</details>

## Verification results (PR #111)

- **CI workflow**: `.github/workflows/pr-ci.yml` reuses `wallet-migration-db` via an isolated `pricing_test` database, runs Catalog/Order/Bidding migrations, sets `PRICING_TEST_REQUIRED=1` and `PRICING_TEST_DATABASE_URL`, runs `scripts/tests/minimum-prices.test.mjs` and `apps/order-service/test/minimum-price-postgres.spec.ts` explicitly, and verifies non-skipped execution via Vitest JSON output (`rhysd/actionlint:1.7.7` passed).
- **Backend static and build**: `pnpm run lint` (0 errors, 10 pre-existing warnings in unrelated `message-service`/`user-trust-service` files), `pnpm run typecheck` (passed), `pnpm run build` (passed).
- **PostgreSQL pricing integration (disposable `postgres:16-alpine`)**: `minimum-prices.test.mjs` (`1/1` passed, `0` skipped) and `minimum-price-postgres.spec.ts` (`1/1` passed, `0` skipped; also fails closed when `PRICING_TEST_REQUIRED=1` and `PRICING_TEST_DATABASE_URL` is empty).
- **Backend service suites**: Catalog (`6` files, `53` tests passed), Bidding (`22` files, `218` passed, `12` skipped in live RabbitMQ/DB specs), Order (`44` files passed `532` tests, `3` DB-gated files/`4` tests skipped when run standalone without DB URLs), Payment (`23` files, `183` passed), and full `pnpm run test` with `pricing_test` + `user_trust_service` (`264` passed / `15` skipped files, `2440` passed / `155` skipped tests).
- **Migrations & production automation**: `wallet-migrations.mjs`, `database-incident.mjs` (all 11 services twice + schema diff + pool exhaustion), `prisma:migrate:user-trust`, `prisma:migrate:{catalog,order,bidding}`, `database_plan.py`, `check-production-config.py`, `validate-production-compose.py`, `env-preflight.test.mjs`, and `deploy/production/tests` (`270` tests: `268` passed, `2` skipped nginx image checks).
- **HG64 Order-to-Tracking integration**: `tsc --noEmit -p apps/tracking-service/test/tsconfig.hg64.json`, `docker-compose.hg64-test.yml` up + `order-to-tracking.compose.spec.ts` (`1/1` file, `3/3` tests passed).
- **Mobile**: `pnpm run lint` (0 errors), `pnpm run type-check` (0 errors), targeted pricing suites (`7/7` files, `72/72` tests passed), and full Jest suite (`145/145` suites, `1238/1238` tests passed).
- **Scope**: Zero files modified under `frontend/`.

## Suggested commit and pull request

Commit `feat(pricing): enforce frozen Catalog minimum across bids and orders`

PR title `Enforce the Catalog minimum at publication, bidding and Order creation`

- Snapshot the authenticated Catalog minimum on publication and enforce it for bids, revisions, proposals and Order creation.
- Add Admin contract documentation, Mobile validation, and an additive migration with a read-only legacy review.
- Verify minimum boundaries, preserved payment amounts, and the migration and data scripts on disposable PostgreSQL (`PRICING_TEST_REQUIRED=1` in PR CI). Stage a normal release with `run_migrations=true` (`vps3` Catalog before `vps2` Order + Bidding) and review the VPS2 legacy report after rollout.
