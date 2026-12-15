CREATE TABLE "user_trust_service"."review_moderation_requests" (
  "idempotency_key" VARCHAR(128) NOT NULL,
  "request_hash" CHAR(64) NOT NULL,
  "response" JSONB,
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "review_moderation_requests_pkey" PRIMARY KEY ("idempotency_key")
);
