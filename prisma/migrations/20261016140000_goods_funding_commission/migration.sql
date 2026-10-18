-- Partial company funding of goods and commission on the funded part. Additive only.
ALTER TYPE "LedgerEntryType" ADD VALUE 'COMMISSION';

ALTER TABLE "receivings" ADD COLUMN "goods_funded_amount" DECIMAL(18,2);
ALTER TABLE "receivings" ADD COLUMN "goods_commission_rate" DECIMAL(7,3);
ALTER TABLE "receivings" ADD COLUMN "goods_commission_amount" DECIMAL(18,2);
