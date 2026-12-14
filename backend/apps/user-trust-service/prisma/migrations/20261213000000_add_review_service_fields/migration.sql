ALTER TABLE "user_trust_service"."worker_reviews"
  ADD COLUMN "service_id" UUID,
  ADD COLUMN "service_name" TEXT;

CREATE INDEX "worker_reviews_service_id_idx"
  ON "user_trust_service"."worker_reviews"("service_id");
