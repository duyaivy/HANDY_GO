-- HG-99: Payment flow cutover (legacy_postpaid vs upfront_escrow), settlement claim locking, and upfront extra costs
CREATE TYPE "order_service"."ExtraCostStatus" AS ENUM (
  'pending_approval',
  'approved',
  'rejected',
  'cancelled'
);

CREATE TYPE "order_service"."PaymentFlow" AS ENUM (
  'legacy_postpaid',
  'upfront_escrow'
);

CREATE TYPE "order_service"."SettlementClaimState" AS ENUM (
  'none',
  'claimed',
  'settled'
);

-- 1. Cutover existing legacy orders safely to 'legacy_postpaid' before switching default to 'upfront_escrow'
ALTER TABLE "order_service"."orders"
  ADD COLUMN "extra_costs_total" DECIMAL(12, 2) NOT NULL DEFAULT 0,
  ADD COLUMN "payment_flow" "order_service"."PaymentFlow" NOT NULL DEFAULT 'legacy_postpaid',
  ADD COLUMN "settlement_claim_state" "order_service"."SettlementClaimState" NOT NULL DEFAULT 'none',
  ADD COLUMN "settlement_claim_id" VARCHAR(150),
  ADD COLUMN "settlement_claimed_at" TIMESTAMPTZ(6),
  ADD COLUMN "settled_at" TIMESTAMPTZ(6);

ALTER TABLE "order_service"."orders"
  ALTER COLUMN "payment_flow" SET DEFAULT 'upfront_escrow';

ALTER TABLE "order_service"."orders"
  ADD CONSTRAINT "orders_extra_costs_total_nonnegative"
  CHECK ("extra_costs_total" >= 0);

CREATE INDEX "orders_payment_flow_status_idx"
  ON "order_service"."orders"("payment_flow", "status");

-- 2. Extra costs table with Order-owned payment reservation tracking
CREATE TABLE "order_service"."order_extra_costs" (
  "id" UUID NOT NULL,
  "order_id" UUID NOT NULL,
  "item_name" VARCHAR(200) NOT NULL,
  "amount" DECIMAL(12, 2) NOT NULL,
  "reason" TEXT NOT NULL,
  "created_by_user_id" UUID NOT NULL,
  "status" "order_service"."ExtraCostStatus" NOT NULL DEFAULT 'pending_approval',
  "payment_state" "order_service"."PaymentState" NOT NULL DEFAULT 'unpaid',
  "active_payment_attempt_id" VARCHAR(150),
  "payment_reserved_at" TIMESTAMPTZ(6),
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
