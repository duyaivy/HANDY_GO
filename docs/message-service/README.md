# Message Service Documentation

Message Service provides conversation and real-time messaging interfaces. The records in this folder cover the database foundation, API and event contracts, integration, and production operations. [Service source](../../backend/apps/message-service/) · [System architecture](../architecture.md)

## Interfaces and data

- [REST contracts](REST-API-CONTRACTS.md) and [OpenAPI definition](openapi.json)
- [Socket.IO contracts](SOCKET-IO-CONTRACTS.md) and [integration events](INTEGRATION-EVENTS.md)
- [Business rules](BUSINESS-RULES.md), [database design](DATABASE-DESIGN.md), and [security design](SECURITY-DESIGN.md)

## Operations

- [Backend production runbook](../../backend/deploy/production/README.md) and [VPS4 provisioning notes](VPS4-PROVISIONING.md)
- [Message Service deployment](PRODUCTION-DEPLOYMENT-RUNBOOK.md), [rollback](PRODUCTION-ROLLBACK-RUNBOOK.md), and [smoke tests](PRODUCTION-SMOKE-TEST.md)

## Implementation history

| Phase | Records |
| --- | --- |
| Phase 1 | [Architecture and decisions](PHASE-1-ARCHITECTURE.md), [implementation plan](IMPLEMENTATION-PLAN.md), [verification](PHASE-1-VERIFICATION.md), and [upstream review](upstream-review.md) |
| Phase 2 | [Execution plan](PHASE-2-EXECUTION-PLAN.md), [implementation report](PHASE-2-IMPLEMENTATION-REPORT.md), [recovery report](PHASE-2-RECOVERY-REPORT.md), [verification](PHASE-2-VERIFICATION.md), and [handoff](PHASE-2-HANDOFF.md) |
| Phase 3 | [Infrastructure handoff](PHASE-3-HANDOFF.md), [implementation report](PHASE-3-IMPLEMENTATION-REPORT.md), [verification](PHASE-3-VERIFICATION.md), and [final handoff](PHASE-3-FINAL-HANDOFF.md) |

- [Upstream integration report](integration-task-report.md)
- [NestJS refactor design](NESTJS-REFACTOR-DESIGN.md) and [refactor report](NESTJS-REFACTOR-REPORT.md)
