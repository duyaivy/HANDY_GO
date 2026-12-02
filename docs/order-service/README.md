# Order Service Documentation

Order owns service requests, booking proposals, and the order lifecycle. Use the [business workflow](../business-workflow.md) for the project overview and the [local demonstration](../demo.md) to reproduce order transitions and tracking updates.

## Feature references

- [Minimum bid price and commission integrity](minimum-bid-price.md)
- [Order dispute and resolution design](../hg-82/README.md)
- [Order-to-Tracking integration](../hg-64/README.md)
- [Prisma schema](../../backend/apps/order-service/prisma/schema.prisma) and [migrations](../../backend/apps/order-service/prisma/migrations/)

## Implementation history

- [HG-32 system design](PLAN_ORDER_SERVICE.md), [implementation plan](order_service_implementation_plan.md), and [execution steps](HG-32_IMPLEMENTATION_STEPS.md)
- [Detailed implementation report](BAO_CAO_CHI_TIET_TASK_HG-32.md) and [completion report](ORDER_SERVICE_COMPLETION_REPORT.md)
- [Mobile integration plan](PLAN_MOBILE_ORDERS_FRONTEND.md) and [interop guide](SMART_INTEROP_INTEGRATION_GUIDE.md)
- [PR #30 remediation plan](PR-30.md), [review tasks](PR-30-tasks-can-sua-va-giu-mock.md), and [re-review](PR-30-recheck-4-yeu-cau.md)
- [D1 security and contracts](D1.md), [D2 transactions and concurrency](D2.md), [D3 messaging](D3.md), and [D4 mobile verification](D4.md)
