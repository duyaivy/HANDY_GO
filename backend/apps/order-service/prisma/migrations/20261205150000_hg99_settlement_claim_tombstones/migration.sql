-- HG-99 PR #116 P1 #10: Durable settlement claim tombstones + monotonic generation fence
-- Prevents released claims (including release-before-claim) from being resurrected by delayed claim requests.
ALTER TABLE "order_service"."orders"
  ADD COLUMN "settlement_claim_generation" INTEGER NOT NULL DEFAULT 0;

CREATE TABLE "order_service"."order_settlement_claim_tombstones" (
  "id" UUID NOT NULL DEFAULT gen_random_uuid(),
  "order_id" UUID NOT NULL,
  "claim_id" VARCHAR(150) NOT NULL,
  "released_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

  CONSTRAINT "order_settlement_claim_tombstones_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "order_settlement_claim_tombstones_order_id_fkey"
    FOREIGN KEY ("order_id") REFERENCES "order_service"."orders"("id")
    ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE UNIQUE INDEX "order_settlement_claim_tombstones_order_claim_key"
  ON "order_service"."order_settlement_claim_tombstones"("order_id", "claim_id");

CREATE INDEX "order_settlement_claim_tombstones_order_released_idx"
  ON "order_service"."order_settlement_claim_tombstones"("order_id", "released_at");
