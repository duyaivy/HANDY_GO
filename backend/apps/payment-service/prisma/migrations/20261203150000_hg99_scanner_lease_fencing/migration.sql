-- HG-99 PR #116 P1 #09: Ownership lease fencing and monotonic claimGeneration CAS on payment_settlements

ALTER TABLE "payment_service"."payment_settlements"
  ADD COLUMN "lease_token" UUID,
  ADD COLUMN "lease_expires_at" TIMESTAMPTZ(6),
  ADD COLUMN "lease_version" INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN "claim_generation" INTEGER NOT NULL DEFAULT 0;
