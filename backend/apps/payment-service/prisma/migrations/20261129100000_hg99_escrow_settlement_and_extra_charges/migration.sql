-- HG-99: 36h escrow settlement scheduling, dispute freeze, and upfront extra charges

-- 1. Extend settlement_status enum for cancelled/fully-refunded escrow settlements
ALTER TYPE "payment_service"."settlement_status" ADD VALUE IF NOT EXISTS 'cancelled';

-- 2. Track immutable base_amount separately from cumulative payment.amount (base + paid extra charges)
ALTER TABLE "payment_service"."payments"
  ADD COLUMN "base_amount" BIGINT;

UPDATE "payment_service"."payments"
  SET "base_amount" = "amount"
  WHERE "base_amount" IS NULL;

ALTER TABLE "payment_service"."payments"
  ADD CONSTRAINT "payments_base_amount_check"
  CHECK ("base_amount" IS NULL OR ("base_amount" > 0 AND "base_amount" <= "amount"));

-- 3. Add 36h settlement release scheduling & dispute freeze metadata
-- Legacy completed settlements already have status IN ('settled', 'receivable') and release_at = NULL,
-- so the auto-settlement scanner will never touch historical orders.
ALTER TABLE "payment_service"."payment_settlements"
  ADD COLUMN "release_at" TIMESTAMPTZ(6),
  ADD COLUMN "dispute_frozen_at" TIMESTAMPTZ(6),
  ADD COLUMN "next_retry_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP;

CREATE INDEX "payment_settlements_due_scan_idx"
  ON "payment_service"."payment_settlements"("status", "dispute_frozen_at", "release_at", "next_retry_at");

-- 4. Create payment_extra_charges table for approved upfront extra costs
CREATE TABLE "payment_service"."payment_extra_charges" (
  "id" UUID NOT NULL,
  "payment_id" UUID NOT NULL,
  "extra_cost_id" UUID NOT NULL,
  "order_id" UUID NOT NULL,
  "amount" BIGINT NOT NULL,
  "status" "payment_service"."payment_status" NOT NULL DEFAULT 'pending',
  "paid_at" TIMESTAMPTZ(6),
  "failure_reason" TEXT,
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMPTZ(6) NOT NULL,

  CONSTRAINT "payment_extra_charges_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "payment_extra_charges_amount_check" CHECK ("amount" > 0),
  CONSTRAINT "payment_extra_charges_payment_id_fkey"
    FOREIGN KEY ("payment_id") REFERENCES "payment_service"."payments"("id")
    ON DELETE RESTRICT ON UPDATE CASCADE
);

CREATE UNIQUE INDEX "payment_extra_charges_extra_cost_id_key"
  ON "payment_service"."payment_extra_charges"("extra_cost_id");

CREATE INDEX "payment_extra_charges_payment_id_status_idx"
  ON "payment_service"."payment_extra_charges"("payment_id", "status");

CREATE INDEX "payment_extra_charges_order_id_idx"
  ON "payment_service"."payment_extra_charges"("order_id");

-- 5. Link payment_attempts optionally to an extra charge (reuses existing attempt reconciler)
ALTER TABLE "payment_service"."payment_attempts"
  ADD COLUMN "extra_charge_id" UUID;

ALTER TABLE "payment_service"."payment_attempts"
  ADD CONSTRAINT "payment_attempts_extra_charge_id_fkey"
  FOREIGN KEY ("extra_charge_id") REFERENCES "payment_service"."payment_extra_charges"("id")
  ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE INDEX "payment_attempts_extra_charge_id_status_idx"
  ON "payment_service"."payment_attempts"("extra_charge_id", "status");
