# Business Workflow

A service request describes the work a customer needs. An order records the agreement to perform that work. The distinction lets Handy Go track offer selection and fulfillment separately.

## From request to completion

| Step | Actor | Outcome |
| --- | --- | --- |
| Publish a request | Customer | The customer selects a catalog service and publishes the work details. Order records the minimum bid price for the new request. |
| Submit and select an offer | Worker and customer | An eligible worker submits a bid. The customer reviews the offers and selects a worker. |
| Confirm readiness and start | Worker | The worker confirms readiness and starts the job. The order moves to `in_progress`. |
| Submit evidence and finish | Worker | The worker submits evidence and finishes the work. The order moves to `awaiting_customer_confirmation`. |
| Confirm completion | Customer | The customer accepts the work. The tracking summary updates to `COMPLETED`. |

AI price estimation provides a reference range. The minimum bid price follows the Catalog and Order rules. [Minimum bid price rules](order-service/minimum-bid-price.md)

## Exceptions and follow-up

- **Rework.** The customer requests a correction after the worker finishes. The order can return to `in_progress`.
- **Dispute.** The customer opens a dispute. Authorized administrators can review and resolve it.
- **Cancellation.** An eligible order can be cancelled. Tracking records the resulting status.
- **Payment.** Tracking updates the payment status when it receives the corresponding event. The local demonstration supplies a test payment event. [Order-to-Tracking tests](../backend/apps/tracking-service/test/order-to-tracking.compose.spec.ts)
