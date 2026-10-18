-- AlterTable
ALTER TABLE "customers" ADD COLUMN IF NOT EXISTS "company_name" TEXT;
ALTER TABLE "customers" ADD COLUMN IF NOT EXISTS "whatsapp" TEXT;
ALTER TABLE "customers" ADD COLUMN IF NOT EXISTS "email" TEXT;
ALTER TABLE "customers" ADD COLUMN IF NOT EXISTS "city" TEXT;
ALTER TABLE "customers" ADD COLUMN IF NOT EXISTS "country" TEXT;
ALTER TABLE "customers" ADD COLUMN IF NOT EXISTS "location_notes" TEXT;
ALTER TABLE "customers" ADD COLUMN IF NOT EXISTS "preferred_shipping_method" "ShipmentMethod";
ALTER TABLE "customers" ADD COLUMN IF NOT EXISTS "internal_notes" TEXT;
ALTER TABLE "customers" ADD COLUMN IF NOT EXISTS "created_by_id" UUID;

ALTER TABLE "customers" DROP CONSTRAINT IF EXISTS "customers_created_by_id_fkey";
ALTER TABLE "customers" ADD CONSTRAINT "customers_created_by_id_fkey" FOREIGN KEY ("created_by_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;
