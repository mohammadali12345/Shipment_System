-- Req 1: per-customer parcel sequence number
-- Each customer gets their own incrementing parcel number (1, 2, 3 …).
-- Existing receivings are backfilled in order of creation so historical records
-- get the same sequence they would have received if the feature had always been on.

ALTER TABLE "receivings" ADD COLUMN "customer_parcel_seq" INTEGER;

-- Backfill: number each customer's receivings oldest-first.
WITH ranked AS (
  SELECT id,
         ROW_NUMBER() OVER (PARTITION BY customer_id ORDER BY created_at, id) AS seq
  FROM "receivings"
)
UPDATE "receivings" r
SET "customer_parcel_seq" = ranked.seq
FROM ranked
WHERE r.id = ranked.id;

ALTER TABLE "receivings" ALTER COLUMN "customer_parcel_seq" SET NOT NULL;

-- Ensure uniqueness per customer.
ALTER TABLE "receivings"
  ADD CONSTRAINT "receivings_customer_parcel_seq_unique"
  UNIQUE (customer_id, customer_parcel_seq);

CREATE INDEX "receivings_customer_parcel_seq_idx" ON "receivings" (customer_id, customer_parcel_seq);
