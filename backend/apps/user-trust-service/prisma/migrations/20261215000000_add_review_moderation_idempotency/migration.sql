CREATE TABLE "user_trust_service"."review_moderation_requests" (
  "idempotency_key" VARCHAR(128) NOT NULL,
  "review_id" UUID NOT NULL,
  "request_hash" CHAR(64) NOT NULL,
  "response" JSONB,
  "expires_at" TIMESTAMPTZ(6) NOT NULL,
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "review_moderation_requests_pkey" PRIMARY KEY ("idempotency_key"),
  CONSTRAINT "review_moderation_requests_review_id_fkey"
    FOREIGN KEY ("review_id")
    REFERENCES "user_trust_service"."worker_reviews"("id")
    ON DELETE CASCADE
    ON UPDATE CASCADE
);

CREATE INDEX "review_moderation_requests_expires_at_idx"
  ON "user_trust_service"."review_moderation_requests"("expires_at");

CREATE INDEX "review_moderation_requests_review_id_idx"
  ON "user_trust_service"."review_moderation_requests"("review_id");
