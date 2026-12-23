-- Unscaled NUMERIC lets the check reject fractions before any rounding.
ALTER TABLE "catalog_service"."services"
ADD COLUMN "inspection_fee" NUMERIC,
ADD CONSTRAINT "services_inspection_fee_whole_vnd_check"
CHECK ("inspection_fee" BETWEEN 0 AND 9999999999 AND "inspection_fee" = trunc("inspection_fee"));
