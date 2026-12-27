ALTER TABLE "order_service"."orders"
 ADD COLUMN "inspection_financial_status" VARCHAR(30),
 ADD COLUMN "inspection_financial_breakdown" JSONB,
 ADD CONSTRAINT "orders_inspection_financial_projection_check" CHECK (
   ("inspection_financial_status" IS NULL AND "inspection_financial_breakdown" IS NULL)
   OR ("inspection_financial_status" IS NOT NULL AND "inspection_financial_status" = 'completed'
     AND "inspection_resolution_id" IS NOT NULL AND "inspection_financial_breakdown" IS NOT NULL
     AND jsonb_typeof("inspection_financial_breakdown") = 'object')
 );
