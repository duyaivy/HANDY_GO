# Demonstration Guide

Run the Order-to-Tracking integration scenario first. It starts local instances of the API Gateway, Catalog, Order, Tracking, PostgreSQL, RabbitMQ, and Redis. The suite creates its own test records and uses a locally generated JWT key pair.

## Requirements

- Node.js 24 and pnpm 10.17.1.
- Docker with Compose v2, plus OpenSSL and `curl`.
- A POSIX-compatible shell. On Windows, use a shell with Docker access such as WSL.

## Start the demonstration stack

Run these commands from the root of a fresh checkout on a development machine. The commands generate keys for this checkout and bind the test services to ports on the machine.

```bash
cd backend
pnpm install --frozen-lockfile
mkdir -p keys
openssl genpkey -algorithm RSA -pkeyopt rsa_keygen_bits:2048 -out keys/jwt-private.pem
openssl pkey -in keys/jwt-private.pem -pubout -out keys/jwt-public.pem

export DATABASE_URL_ORDER=postgresql://ci:ci@127.0.0.1:5432/prisma_generate
export DATABASE_URL_TRACKING=postgresql://ci:ci@127.0.0.1:5432/prisma_generate
pnpm run prisma:generate:catalog
pnpm run prisma:generate:order
pnpm run prisma:generate:tracking
unset DATABASE_URL_ORDER DATABASE_URL_TRACKING

docker compose -f docker-compose.hg64-test.yml up --build --wait -d
curl --fail --silent --show-error http://127.0.0.1:3300/health
```

The first build downloads dependencies and container images. Compose applies migrations for Catalog, Order, and Tracking before the applications start. The health endpoint should return HTTP `200`.

## Run the scenario

Run the following from `backend/`. The connection strings belong to the disposable Compose stack.

```bash
HG64_E2E_REQUIRED=1 \
HG64_CATALOG_DATABASE_URL='postgresql://hg64_catalog:hg64_local_test@127.0.0.1:55442/hg64_catalog?schema=catalog_service' \
HG64_ORDER_DATABASE_URL='postgresql://hg64_order:hg64_local_test@127.0.0.1:55440/hg64_order?schema=order_service' \
HG64_TRACKING_DATABASE_URL='postgresql://hg64_tracking:hg64_local_test@127.0.0.1:55441/hg64_tracking?schema=tracking_service' \
HG64_ORDER_URL=http://127.0.0.1:3304 \
HG64_GATEWAY_URL=http://127.0.0.1:3300 \
HG64_RABBITMQ_URL=amqp://hg64:hg64_local_test@127.0.0.1:5673 \
HG64_JWT_PRIVATE_KEY_PATH=keys/jwt-private.pem \
pnpm exec vitest run apps/tracking-service/test/order-to-tracking.compose.spec.ts
```

Expect three passing tests. They verify order state changes and live updates, rework, dispute and cancellation handling, and the handling of events that arrive before an order is created. The payment status check uses a test event.

When finished, remove this demonstration stack and its disposable volumes from `backend/`.

```bash
docker compose -f docker-compose.hg64-test.yml down -v
```

## Optional interactive demonstration

Use a separately prepared demo environment for the mobile or administration interfaces. It needs a reachable API Gateway, seeded catalog data, and test accounts for the roles shown. Interactive flows involving email, media, push notifications, payment, or identity verification also need the corresponding sandbox integrations. Use synthetic test data during demonstrations.

- **Android.** Use an Android emulator, Node.js 20, and pnpm 10.12.3. Run `pnpm install --frozen-lockfile` from `mobile/` and configure `.env` from `.env.example`. Set `EXPO_PUBLIC_APP_ENV=development` and point `EXPO_PUBLIC_API_URL` to the demo gateway's `/api/v1` base URL. The Android emulator can use `http://10.0.2.2:3000/api/v1` when the full backend runs on the same computer. Install the development build with `pnpm run android`. For subsequent runs, start Metro with `pnpm exec expo start --dev-client --host localhost`. [Mobile setup](../mobile/README.md) · [Mobile ENV template](../mobile/.env.example)
- **Web.** Set `NEXT_PUBLIC_API_ENDPOINT` to the demo gateway's `/api/v1` base URL. Open the public web page or sign in with an authorized demo account to view `/manager/dashboard`. [Web setup](../frontend/README.md)
