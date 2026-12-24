ALTER TABLE "payment_service"."payment_inspection_resolutions"
  DROP CONSTRAINT "payment_inspection_resolutions_state_check",
  ADD CONSTRAINT "payment_inspection_resolutions_state_check" CHECK ("state" IN ('pending_verification','waiting_refund','refund_verified','needs_review','no_payment','settlement_ready','settled'));
