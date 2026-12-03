# System Architecture

The Expo mobile app serves customers and workers. The Next.js application provides public pages and a role-protected administration workspace. The API Gateway applies authentication and routes requests to the services that own each domain.

```mermaid
flowchart LR
    Mobile[Expo mobile app] --> Gateway[API Gateway]
    Web[Next.js web app] --> Gateway
    Gateway --> Services[NestJS domain services]
    Services --> PostgreSQL[(Service-owned PostgreSQL databases)]
    Services --> RabbitMQ[RabbitMQ events]
    RabbitMQ --> Services
    Services --> Redis[(Redis)]
    Services --> AI[FastAPI inference service]
    Services --> Cloudinary[Cloudinary media storage]
    Gateway -->|Server-sent events| Mobile
```

## Service responsibilities

| Services | Responsibilities |
| --- | --- |
| Auth and User Trust | Authentication, user profiles, worker eligibility, and identity verification workflows |
| Catalog | Service categories, catalog entries, and configured price ranges |
| Order, Bidding, and Matching | Service requests, orders, price offers, and candidate selection |
| Tracking | Timeline and order summary projections, with live updates through the gateway |
| Message and Notification | Conversations, messaging events, and user notifications |
| Payment and Wallet | Payment operations and wallet ledger operations |
| AI | Identity document OCR, face matching, worker ranking, and reference price estimation |

## Data and interfaces

- Each database-owning service has its own runtime connection setting, Prisma schema, and migration history. Cross-service reads use the owning service's interface. For example, Order retrieves pricing from Catalog over HTTP. [Backend source](../backend/apps/) · [Service inventory](../backend/deploy/production/services.json)
- Order records outgoing events in an outbox. A publisher sends them to RabbitMQ, and Tracking builds a read model for timelines and summaries. The integration suite exercises duplicate delivery and out-of-order events. [Order-to-Tracking tests](../backend/apps/tracking-service/test/order-to-tracking.compose.spec.ts)
- The backend deployment uses four VPS hosts. Nginx provides the public edge on VPS1, and internal cross-host requests use WireGuard. The AI service has its own Azure Container Apps deployment workflow. [Backend deployment runbook](../backend/deploy/production/README.md) · [AI deployment workflow](../.github/workflows/ai-azure-container-apps.yml)
