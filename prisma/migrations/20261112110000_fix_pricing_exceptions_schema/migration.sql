-- Fix customer_pricing_exceptions to match Prisma schema expectations.
-- The table was created by hand in 20261025120000 with TEXT method, DB-side
-- UUID default and NO ACTION FKs. Bring it in line with the Prisma model.

-- 1. Convert method TEXT → ShipmentMethod enum (safe: table is empty in dev)
ALTER TABLE "customer_pricing_exceptions"
  ALTER COLUMN "method" TYPE "ShipmentMethod"
  USING "method"::"ShipmentMethod";

-- 2. Drop DB-side default on id (Prisma owns UUID generation at application level)
ALTER TABLE "customer_pricing_exceptions"
  ALTER COLUMN "id" DROP DEFAULT;

-- 3. Drop DB-side default on updated_at (Prisma @updatedAt sets this per update)
ALTER TABLE "customer_pricing_exceptions"
  ALTER COLUMN "updated_at" DROP DEFAULT;

-- 4. Rebuild FKs with RESTRICT / CASCADE to match Prisma's @relation defaults

-- customer_id FK
ALTER TABLE "customer_pricing_exceptions"
  DROP CONSTRAINT "customer_pricing_exceptions_customer_id_fkey";
ALTER TABLE "customer_pricing_exceptions"
  ADD CONSTRAINT "customer_pricing_exceptions_customer_id_fkey"
    FOREIGN KEY ("customer_id") REFERENCES "customers"("id")
    ON DELETE RESTRICT ON UPDATE CASCADE;

-- goods_type_id FK
ALTER TABLE "customer_pricing_exceptions"
  DROP CONSTRAINT "customer_pricing_exceptions_goods_type_id_fkey";
ALTER TABLE "customer_pricing_exceptions"
  ADD CONSTRAINT "customer_pricing_exceptions_goods_type_id_fkey"
    FOREIGN KEY ("goods_type_id") REFERENCES "goods_types"("id")
    ON DELETE RESTRICT ON UPDATE CASCADE;

-- currency_id FK
ALTER TABLE "customer_pricing_exceptions"
  DROP CONSTRAINT "customer_pricing_exceptions_currency_id_fkey";
ALTER TABLE "customer_pricing_exceptions"
  ADD CONSTRAINT "customer_pricing_exceptions_currency_id_fkey"
    FOREIGN KEY ("currency_id") REFERENCES "currencies"("id")
    ON DELETE RESTRICT ON UPDATE CASCADE;
