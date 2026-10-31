-- Req 5: Turkey Warehouse partial receiving support
-- An INCOMPLETE receiving can be saved without weight; it cannot proceed to a shipment
-- until weight is confirmed (status promoted to RECEIVED by an update).

-- 1. Add INCOMPLETE status to the enum (must come before RECEIVED in the workflow)
ALTER TYPE "ReceivingStatus" ADD VALUE IF NOT EXISTS 'INCOMPLETE' BEFORE 'RECEIVED';

-- 2. Make weight_kg nullable so an incomplete receiving can be saved without it.
--    The existing CHECK (weight_kg > 0) allows NULL (NULL > 0 evaluates to NULL in
--    PostgreSQL, which does not trigger the constraint), so no constraint change is needed.
ALTER TABLE "receivings" ALTER COLUMN "weight_kg" DROP NOT NULL;

-- 3. Partial receivings also start with null weight on receiving_lines.
ALTER TABLE "receiving_lines" ALTER COLUMN "weight_kg" DROP NOT NULL;
