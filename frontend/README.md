# Handy Go Web Application

The Next.js web application provides public service pages and an administration workspace for the catalog, accounts, orders, disputes, and payment operations. Web API routes call the backend API Gateway.

## Run locally

Use Node.js 20, as configured in [PR CI](../.github/workflows/pr-ci.yml). From `frontend/`, install dependencies and create the local configuration.

```bash
npm ci
cp .env.example .env.local
```

Set `NEXT_PUBLIC_API_ENDPOINT` in `.env.local` to the demo gateway's API base URL. A full backend running locally uses `http://localhost:3000/api/v1` by default. Set `NEXT_PUBLIC_URL` to `http://localhost:3100`.

```bash
npm run dev -- --port 3100
```

Open `http://localhost:3100`. The administration workspace at `/manager/dashboard` requires an authorized account in the configured backend environment.

## Verify

The production build downloads the Be Vietnam Pro font through `next/font`. Ensure the build environment can reach Google Fonts.

```bash
npm run lint
npm test
npm run build
```

See the [demonstration guide](../docs/demo.md) for the backend scenario and demo account requirements.
