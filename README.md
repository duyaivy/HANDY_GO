# Handy Go · PBL6

Handy Go is a platform for booking local home services. Customers publish service requests, review offers, and track the work. Workers manage jobs from the mobile app. Administrators use the web application to manage the catalog and review operational cases such as disputes and refunds.

## Start here

Follow the [demonstration guide](docs/demo.md) to run a local Order-to-Tracking scenario with test data. The [documentation index](docs/README.md) links to the architecture, business workflow, and verification commands.

## Repository layout

| Directory | Purpose |
| --- | --- |
| [Backend](backend/) | NestJS API Gateway and domain services, PostgreSQL migrations, and deployment automation |
| [Mobile](mobile/) | React Native and Expo application for customers and workers |
| [Web](frontend/README.md) | Next.js public pages and administration workspace |
| [AI](ai/) | FastAPI service for identity checks, worker ranking, and reference price estimation |
| [Documentation](docs/README.md) | Architecture, business workflows, demonstration, and verification |
