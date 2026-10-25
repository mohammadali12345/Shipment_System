-- AlterTable: add whatsapp_notified_at to receivings (nullable, safe additive)
ALTER TABLE "receivings" ADD COLUMN IF NOT EXISTS "whatsapp_notified_at" TIMESTAMPTZ;

-- AlterTable: add whatsapp_notified_at to deliveries (nullable, safe additive)
ALTER TABLE "deliveries" ADD COLUMN IF NOT EXISTS "whatsapp_notified_at" TIMESTAMPTZ;
