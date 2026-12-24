ALTER TABLE "order_service"."order_inspections"
  ADD COLUMN "decision_id" UUID,
  ADD COLUMN "decision_request_id" VARCHAR(100),
  ADD COLUMN "decision" VARCHAR(30),
  ADD COLUMN "decided_by_user_id" UUID,
  ADD COLUMN "decided_at" TIMESTAMPTZ(6),
  ADD CONSTRAINT "order_inspections_decision_check" CHECK (
    ("decision_id" IS NULL AND "decision_request_id" IS NULL AND "decision" IS NULL
      AND "decided_by_user_id" IS NULL AND "decided_at" IS NULL)
    OR (
      "decision_id" IS NOT NULL AND "decision_request_id" IS NOT NULL AND "decision" IS NOT NULL
      AND "decided_by_user_id" IS NOT NULL AND "decided_at" IS NOT NULL
      AND "decided_at" >= "submitted_at" AND "decided_at" < "decision_deadline_at"
      AND (("decision" = 'accept_original' AND "recommendation" = 'retain_price' AND "extra_cost_id" IS NULL)
        OR ("decision" = 'accept_extra_cost' AND "recommendation" = 'additional_cost' AND "extra_cost_id" IS NOT NULL))
    )
  );
CREATE UNIQUE INDEX "order_inspections_decision_id_key" ON "order_service"."order_inspections"("decision_id");
