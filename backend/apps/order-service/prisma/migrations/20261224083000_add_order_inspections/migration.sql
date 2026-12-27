CREATE TABLE "order_service"."order_inspections" (
    "id" UUID NOT NULL,
    "order_id" UUID NOT NULL,
    "client_report_id" VARCHAR(100) NOT NULL,
    "report_fingerprint" VARCHAR(64) NOT NULL,
    "submitted_by_user_id" UUID NOT NULL,
    "actual_condition" TEXT NOT NULL,
    "arrival_confirmed" BOOLEAN NOT NULL,
    "recommendation" VARCHAR(30) NOT NULL,
    "extra_cost_id" UUID,
    "submitted_at" TIMESTAMPTZ(6) NOT NULL,
    "decision_deadline_at" TIMESTAMPTZ(6) NOT NULL,
    CONSTRAINT "order_inspections_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "order_inspections_report_check" CHECK (
        "arrival_confirmed" AND char_length(btrim("actual_condition")) BETWEEN 1 AND 2000
        AND "decision_deadline_at" = "submitted_at" + INTERVAL '30 minutes'
        AND (("recommendation" = 'retain_price' AND "extra_cost_id" IS NULL)
          OR ("recommendation" = 'additional_cost' AND "extra_cost_id" IS NOT NULL))
    ),
    CONSTRAINT "order_inspections_order_id_fkey" FOREIGN KEY ("order_id") REFERENCES "order_service"."orders"("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "order_inspections_extra_cost_id_fkey" FOREIGN KEY ("extra_cost_id") REFERENCES "order_service"."order_extra_costs"("id") ON DELETE RESTRICT ON UPDATE CASCADE
);
CREATE UNIQUE INDEX "order_inspections_order_id_key" ON "order_service"."order_inspections"("order_id");
CREATE UNIQUE INDEX "order_inspections_extra_cost_id_key" ON "order_service"."order_inspections"("extra_cost_id");
CREATE UNIQUE INDEX "order_inspections_id_order_id_key" ON "order_service"."order_inspections"("id", "order_id");
CREATE INDEX "order_inspections_decision_deadline_at_idx" ON "order_service"."order_inspections"("decision_deadline_at");

ALTER TABLE "order_service"."order_evidences"
    ADD COLUMN "inspection_id" UUID,
    ADD COLUMN "inspection_public_id" VARCHAR(512),
    ADD CONSTRAINT "order_evidences_inspection_check" CHECK (
        ("evidence_type" = 'inspection' AND "inspection_id" IS NOT NULL AND "inspection_public_id" IS NOT NULL AND "media_type" = 'image')
        OR ("evidence_type" <> 'inspection' AND "inspection_id" IS NULL AND "inspection_public_id" IS NULL)
    ),
    ADD CONSTRAINT "order_evidences_inspection_id_order_id_fkey" FOREIGN KEY ("inspection_id", "order_id") REFERENCES "order_service"."order_inspections"("id", "order_id") ON DELETE CASCADE ON UPDATE CASCADE;
CREATE UNIQUE INDEX "order_evidences_inspection_id_inspection_public_id_key" ON "order_service"."order_evidences"("inspection_id", "inspection_public_id");
