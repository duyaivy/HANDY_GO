# Mobile Payment and Wallet (HG-71)

These records cover customer and worker payment and wallet workflows through the API Gateway. They document internal bank verification for withdrawals and balance snapshots before and after ledger transactions. PR #92 introduced the balance snapshots on `main`.

## Business rules and verification

- [Business rules and lifecycle](BUSINESS-RULES.md) and [worker wallet and payment plan](WORKER-WALLET-PAYMENT-PLAN.md)
- [Local Docker setup](LOCAL-DOCKER.md)
- [Status and remaining issues as of 2026-11-21](BAO-CAO-TIEN-DO-VA-LOI-CON-LAI-2026-11-21.md)
- [Walkthrough](WALKTHROUGH.md), [quality gate results](evidence/quality-gates.json), and [review progress log](TIEN-DO.md)

The automated checks use Jest and mocked APIs. See the walkthrough for the status of device, live backend, and VNPAY verification. The documented handoff excludes personal sandbox tools and Maestro setup.

## Customer implementation records

| Part | Topic | Implementation reference |
| --- | --- | --- |
| [1](PHAN-1-DATA-AND-API-CONTRACTS.md) | DTOs, API contracts, and monetary precision | `eff84c9` |
| [2](PHAN-2-HOOKS-AND-STATE-MANAGEMENT.md) | Query state, polling, retry, and idempotency | `767ed6f` |
| [3](PHAN-3-WALLET-BALANCE-AND-TOPUP-UI.md) | Wallet card, privacy, and sandbox top-ups | `1115b6c` |
| [4](PHAN-4-TRANSACTION-HISTORY-AND-FILTERS.md) | Transaction history, filters, and details | `62c31c4` |
| [5](PHAN-5-PAYMENT-METHODS-SCREEN.md) | Payment methods and account defaults | `1b1e0f9` |
| [6](PHAN-6-ORDER-PAYMENT-INTEGRATION.md) | Order completion, payment, and top-up recovery | `9540845` |
| [7](PHAN-7-E2E-TESTING-AND-POLISH.md) | Regression checks, acceptance criteria, and handoff | [Walkthrough](WALKTHROUGH.md) |

The business rules and Part 1 document the `point` and `cash` payment methods, integer amounts serialized as strings, and idempotency rules by endpoint. Individual implementation records explain departures from the initial design.
