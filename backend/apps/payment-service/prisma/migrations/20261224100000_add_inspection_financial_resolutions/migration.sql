CREATE TABLE "payment_service"."payment_inspection_resolutions" (
 "payment_id" UUID PRIMARY KEY REFERENCES "payment_service"."payments"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
 "decision_id" UUID NOT NULL UNIQUE,
 "disposition" VARCHAR(30) NOT NULL CHECK ("disposition" IN ('valid_inspection_fee','no_inspection_fee')),
 "fee_snapshot" BIGINT NOT NULL CHECK ("fee_snapshot" >= 0),
 "state" VARCHAR(30) NOT NULL DEFAULT 'pending_verification' CHECK ("state" IN ('pending_verification','waiting_refund','refund_verified','needs_review','no_payment','settled')),
 "paid_amount" BIGINT,
 "prior_refund_amount" BIGINT,
 "refund_target" BIGINT,
 "refund_id" UUID UNIQUE REFERENCES "payment_service"."refunds"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
 "appeal_refund_id" UUID UNIQUE REFERENCES "payment_service"."refunds"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
 "appeal_deadline_at" TIMESTAMPTZ(6),
 "appeal_resolved_at" TIMESTAMPTZ(6),
 "next_retry_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
 "failure_reason" TEXT,
 "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
 "updated_at" TIMESTAMPTZ(6) NOT NULL,
 CHECK (("paid_amount" IS NULL AND "prior_refund_amount" IS NULL AND "refund_target" IS NULL)
 OR ("paid_amount" IS NOT NULL AND "paid_amount" >= 0 AND "prior_refund_amount" IS NOT NULL AND "prior_refund_amount" >= 0 AND "refund_target" IS NOT NULL AND "prior_refund_amount" <= "refund_target" AND "refund_target" <= "paid_amount")),
 CHECK ("appeal_refund_id" IS NULL OR "appeal_refund_id" <> "refund_id")
);
CREATE INDEX "payment_inspection_resolutions_state_next_retry_at_idx" ON "payment_service"."payment_inspection_resolutions"("state","next_retry_at");
