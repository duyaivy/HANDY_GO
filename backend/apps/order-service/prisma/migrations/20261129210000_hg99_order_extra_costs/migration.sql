-- HG-99: Support upfront extra costs during order execution
CREATE TYPE "order_service"."ExtraCostStatus" AS ENUM (
  'pending_approval',
  'approved',
  'rejected',
  'cancelled'
);

ALTER TABLE "order_service"."orders"
  ADD COLUMN "extra_costs_total" DECIMAL(12, 2) NOT NULL DEFAULT 0;

ALTER TABLE "order_service"."orders"
  ADD CONSTRAINT "orders_extra_costs_total_nonnegative"
  CHECK ("extra_costs_total" >= 0);

CREATE TABLE "order_service"."order_extra_costs" (
  "id" UUID NOT NULL DEFAULT gen_random_uuid(),
  "order_id" UUID NOT NULL,
  "item_name" VARCHAR(200) NOT NULL,
  "amount" DECIMAL(12, 2) NOT NULL,
  "reason" TEXT NOT NULL,
  "created_by_user_id" UUID NOT NULL,
  "status" "order_service"."ExtraCostStatus" NOT NULL DEFAULT 'pending_approval',
  "payment_state" "order_service"."PaymentState" NOT NULL DEFAULT 'unpaid',
  "approved_at" TIMESTAMPTZ(6),
  "rejected_at" TIMESTAMPTZ(6),
  "rejection_note" TEXT,
  "paid_at" TIMESTAMPTZ(6),
  "cancelled_at" TIMESTAMPTZ(6),
  "version" INTEGER NOT NULL DEFAULT 0,
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMPTZ(6) NOT NULL,

  CONSTRAINT "order_extra_costs_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "order_extra_costs_amount_positive" CHECK ("amount" > 0),
  CONSTRAINT "order_extra_costs_order_id_fkey"
    FOREIGN KEY ("order_id") REFERENCES "order_service"."orders"("id")
    ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE INDEX "order_extra_costs_order_id_status_idx"
  ON "order_service"."order_extra_costs"("order_id", "status");

CREATE INDEX "order_extra_costs_order_id_payment_state_idx"
  ON "order_service"."order_extra_costs"("order_id", "payment_state");
