ALTER TABLE "order_service"."orders"
  ADD COLUMN "inspection_resolution_id" UUID,
  ADD COLUMN "inspection_disposition" VARCHAR(30),
  ADD COLUMN "inspection_cancellation_reason" VARCHAR(30),
  ADD COLUMN "inspection_resolution_request_id" VARCHAR(100),
  ADD COLUMN "inspection_resolution_actor_id" UUID,
  ADD COLUMN "inspection_appeal_deadline_at" TIMESTAMPTZ(6),
  ADD COLUMN "inspection_appeal_resolved_at" TIMESTAMPTZ(6),
  ADD CONSTRAINT "orders_inspection_resolution_check" CHECK (
    ("inspection_resolution_id" IS NULL AND "inspection_disposition" IS NULL
      AND "inspection_cancellation_reason" IS NULL AND "inspection_resolution_request_id" IS NULL
      AND "inspection_resolution_actor_id" IS NULL AND "inspection_appeal_deadline_at" IS NULL
      AND "inspection_appeal_resolved_at" IS NULL)
    OR (
      "inspection_resolution_id" IS NOT NULL AND "inspection_policy_version" IS NOT NULL
      AND "inspection_disposition" IS NOT NULL AND "inspection_disposition" IN ('valid_inspection_fee','no_inspection_fee')
      AND "inspection_cancellation_reason" IS NOT NULL AND "inspection_cancellation_reason" IN ('before_report','reject_repair','customer_cancel','timeout','admin_dispute')
      AND "cancelled_at" IS NOT NULL
      AND "status" IN ('cancelled','disputed')
      AND ("inspection_cancellation_reason" <> 'timeout' OR "inspection_resolution_actor_id" IS NULL)
      AND ("inspection_cancellation_reason" <> 'reject_repair' OR ("inspection_resolution_request_id" IS NOT NULL AND "inspection_resolution_actor_id" IS NOT NULL))
      AND ("inspection_disposition" <> 'valid_inspection_fee' OR "inspection_appeal_deadline_at" IS NOT NULL)
      AND ("inspection_appeal_deadline_at" IS NULL OR "inspection_appeal_deadline_at" = "cancelled_at" + INTERVAL '24 hours')
      AND ("inspection_appeal_resolved_at" IS NULL OR "inspection_appeal_deadline_at" IS NOT NULL)
    )
  );
CREATE UNIQUE INDEX "orders_inspection_resolution_id_key" ON "order_service"."orders"("inspection_resolution_id");

-- A successful pre-repair dispute resume permits a manual decision without
-- restarting the automatic timeout or rewriting the original report deadline.
ALTER TABLE "order_service"."order_inspections"
  ADD COLUMN "decision_resumed_at" TIMESTAMPTZ(6),
  DROP CONSTRAINT "order_inspections_decision_check",
  ADD CONSTRAINT "order_inspections_decision_check" CHECK (
    ("decision_id" IS NULL AND "decision_request_id" IS NULL AND "decision" IS NULL
      AND "decided_by_user_id" IS NULL AND "decided_at" IS NULL)
    OR (
      "decision_id" IS NOT NULL AND "decision_request_id" IS NOT NULL AND "decision" IS NOT NULL
      AND "decided_by_user_id" IS NOT NULL AND "decided_at" IS NOT NULL
      AND "decided_at" >= "submitted_at"
      AND ("decided_at" < "decision_deadline_at" OR ("decision_resumed_at" IS NOT NULL AND "decided_at" >= "decision_resumed_at"))
      AND (("decision" = 'accept_original' AND "recommendation" = 'retain_price' AND "extra_cost_id" IS NULL)
        OR ("decision" = 'accept_extra_cost' AND "recommendation" = 'additional_cost' AND "extra_cost_id" IS NOT NULL))
    )
  );
