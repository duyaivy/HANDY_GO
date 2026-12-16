ALTER TABLE "worker_service_areas"
  ADD COLUMN "area_label" VARCHAR(255);

CREATE INDEX "worker_service_areas_area_label_idx"
  ON "worker_service_areas" ("area_label");
