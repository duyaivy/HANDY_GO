UPDATE "worker_service_areas"
SET "area_label" = NULL
WHERE "area_label" IS NOT NULL;
