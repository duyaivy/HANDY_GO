ALTER TABLE "payment_service"."payments"
ADD COLUMN "inspection_fee_snapshot" BIGINT,
ADD COLUMN "inspection_policy_version" VARCHAR(40),
ADD CONSTRAINT "payments_inspection_snapshot_check"
CHECK (
  ("inspection_fee_snapshot" IS NULL AND "inspection_policy_version" IS NULL)
  OR (
    "inspection_fee_snapshot" IS NOT NULL
    AND "inspection_policy_version" IS NOT NULL
    AND "inspection_fee_snapshot" BETWEEN 0 AND COALESCE("base_amount", "amount")
  )
);
