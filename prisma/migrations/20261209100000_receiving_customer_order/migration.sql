-- Goods received in Turkey can belong to a customer order directly, without a merchant order (owner request 9 Dec 2026).
-- Additive: a new nullable column, filled for existing receivings from their merchant order. No row is removed or
-- otherwise changed.
ALTER TABLE "receivings" ADD COLUMN IF NOT EXISTS "customer_order_id" UUID;

UPDATE "receivings" r
SET "customer_order_id" = mo."customer_order_id"
FROM "merchant_orders" mo
WHERE r."merchant_order_id" = mo."id" AND r."customer_order_id" IS NULL;

CREATE INDEX IF NOT EXISTS "receivings_customer_order_id_idx" ON "receivings"("customer_order_id");

DO $$ BEGIN
  ALTER TABLE "receivings" ADD CONSTRAINT "receivings_customer_order_id_fkey"
    FOREIGN KEY ("customer_order_id") REFERENCES "customer_orders"("id") ON DELETE SET NULL ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
