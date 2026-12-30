-- Fee charged to the customer for sending the goods money outside (percent chosen by the Admin). Empty on older records = no fee was charged.
ALTER TABLE "receivings" ADD COLUMN "goods_transfer_fee_rate" DECIMAL(7,3);
ALTER TABLE "receivings" ADD COLUMN "goods_transfer_fee_amount" DECIMAL(18,2);
