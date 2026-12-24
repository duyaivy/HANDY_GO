-- A reminder is recorded atomically with its transactional outbox event.
ALTER TABLE "order_service"."order_inspections"
  ADD COLUMN "reminder_enqueued_at" TIMESTAMPTZ(6);
