ALTER TABLE "order_service"."service_requests"
ADD COLUMN "minimum_bid_price_snapshot" DECIMAL(12,2),
ADD CONSTRAINT "service_requests_minimum_bid_price_snapshot_check"
CHECK ("minimum_bid_price_snapshot" BETWEEN 1 AND 9999999999
  AND "minimum_bid_price_snapshot" = trunc("minimum_bid_price_snapshot")) NOT VALID;
