-- HG-99 PR #116 P1 #08: Persist durable Order settlement claim release intent until terminal ACK

ALTER TABLE "payment_service"."payment_settlements"
  ADD COLUMN "pending_release_claim_id" VARCHAR(150),
  ADD COLUMN "pending_release_settled" BOOLEAN,
  ADD COLUMN "pending_release_settled_at" TIMESTAMPTZ(6);

CREATE INDEX "payment_settlements_pending_release_idx"
  ON "payment_service"."payment_settlements"("pending_release_claim_id", "next_retry_at");
