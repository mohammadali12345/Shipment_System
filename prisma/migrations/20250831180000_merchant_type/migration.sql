-- CreateEnum
CREATE TYPE "MerchantType" AS ENUM ('MERCHANT', 'SUPPLIER', 'TRADER');

-- AlterTable
ALTER TABLE "merchants" ADD COLUMN "merchant_type" "MerchantType" NOT NULL DEFAULT 'MERCHANT';

-- Migrate from notes workaround
UPDATE "merchants" SET "merchant_type" = 'SUPPLIER' WHERE "notes" ILIKE '%Type: Supplier%';
UPDATE "merchants" SET "merchant_type" = 'TRADER' WHERE "notes" ILIKE '%Type: Trader%';
UPDATE "merchants" SET "merchant_type" = 'MERCHANT' WHERE "notes" ILIKE '%Type: Merchant%';
