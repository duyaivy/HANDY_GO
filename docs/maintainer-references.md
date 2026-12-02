# Maintainer References

Use the [documentation index](README.md) for the project overview and demonstration. Ticket plans, reviews, and test reports describe the implementation at the time they were written. Verify current behavior against the source, migrations, and tests.

## Service and operations references

- [Order Service](order-service/README.md), [Message Service](message-service/README.md), and [Payment Service](payment-service/README.md)
- [Backend development notes](../backend/README.md), [AI setup](../ai/README.md), and [mobile development and release notes](../mobile/README.md)
- [Backend production runbook](../backend/deploy/production/README.md)
- [Database models](dbml/) and [system architecture](architecture.md)

## Ticket records

| Ticket | Topic |
| --- | --- |
| HG-63 | [Mobile interface follow-up and verification](hg-63-followup/README.md) |
| HG-64 | [Order-to-Tracking integration](hg-64/README.md) |
| HG-71 | [Mobile payment and wallet](hg-71-mobile-app-payment-wallet/README.md) |
| HG-74 | [Admin dashboard API](hg-74-api-be-dashboard/README.md) |
| HG-75 | [Admin web dashboard document](hg-75-admin-web-dashboard/HG75.pdf) |
| HG-82 | [Order disputes and admin resolution](hg-82/README.md) |
| HG-95 | [Catalog service suggestions](hg-95/README.md) |

## Reviews, reports, and plans

- [Pull request reviews](reviews/README.md)
- [Project reports](reports/README.md) and [payment verification evidence](payment-service/evidence/README.md)

Use lowercase kebab-case for directory names, such as `message-service` and `hg-64`. Keep ticket IDs in ticket directory names and use repository-relative links. Before preparing a submission archive, review its contents for credentials, live configuration, production logs, and personal data. Include the source and documents required by the submission instructions.
