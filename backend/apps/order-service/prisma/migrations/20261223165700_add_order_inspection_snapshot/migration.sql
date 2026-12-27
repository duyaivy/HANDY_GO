ALTER TABLE "order_service"."orders"
ADD COLUMN "inspection_fee_snapshot" NUMERIC,
ADD COLUMN "inspection_policy_version" VARCHAR(40),
ADD COLUMN "inspection_acknowledged_by" UUID,
ADD COLUMN "inspection_acknowledged_version" VARCHAR(40),
ADD COLUMN "inspection_acknowledged_at" TIMESTAMPTZ(6),
ADD CONSTRAINT "orders_inspection_snapshot_check"
CHECK (
  ("inspection_fee_snapshot" IS NULL AND "inspection_policy_version" IS NULL)
  OR (
    "inspection_fee_snapshot" IS NOT NULL
    AND "inspection_policy_version" IS NOT NULL
    AND "inspection_fee_snapshot" BETWEEN 0 AND "agreed_price"
    AND "inspection_fee_snapshot" = trunc("inspection_fee_snapshot")
  )
),
ADD CONSTRAINT "orders_inspection_acknowledgement_check"
CHECK (
  ("inspection_acknowledged_at" IS NULL AND "inspection_acknowledged_by" IS NULL AND "inspection_acknowledged_version" IS NULL)
  OR (
    "inspection_fee_snapshot" IS NOT NULL
    AND "inspection_acknowledged_at" IS NOT NULL
    AND "inspection_acknowledged_by" IS NOT NULL
    AND "inspection_acknowledged_version" IS NOT NULL
    AND "inspection_acknowledged_by" = "customer_user_id"
    AND "inspection_acknowledged_version" = "inspection_policy_version"
  )
);
