ALTER TABLE "drivers" ADD COLUMN "default_delivery_earning" DECIMAL(18,2);

ALTER TABLE "deliveries" ADD COLUMN "driver_earning_amount" DECIMAL(18,2);
ALTER TABLE "deliveries" ADD COLUMN "driver_earning_expense_id" UUID;
CREATE UNIQUE INDEX "deliveries_driver_earning_expense_id_key" ON "deliveries"("driver_earning_expense_id");
