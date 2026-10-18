-- Phase 5: the database repeats the input rules, so no path (screen, API, import, script) can store an impossible value.
-- Each rule is added NOT VALID and then validated: existing rows are checked and the migration STOPS with a message if
-- any existing row breaks a rule. Nothing is changed or removed.

ALTER TABLE "receivings" ADD CONSTRAINT "receivings_counts_valid"
  CHECK ("parcels" > 0 AND "pieces" > 0 AND "goods_amount_paid" >= 0) NOT VALID;
ALTER TABLE "receivings" VALIDATE CONSTRAINT "receivings_counts_valid";

ALTER TABLE "shipments" ADD CONSTRAINT "shipments_counts_valid"
  CHECK ("parcels" > 0 AND "pieces" > 0) NOT VALID;
ALTER TABLE "shipments" VALIDATE CONSTRAINT "shipments_counts_valid";

-- A shipment charge can never be negative: fees and discount are not negative, and the discount cannot exceed the charge.
ALTER TABLE "shipments" ADD CONSTRAINT "shipments_amounts_valid"
  CHECK ("shipping_rate_per_kg" >= 0 AND "base_shipping_charge" >= 0 AND "delivery_fee" >= 0 AND "additional_fees" >= 0
     AND "discount" >= 0 AND "final_shipping_charge" >= 0) NOT VALID;
ALTER TABLE "shipments" VALIDATE CONSTRAINT "shipments_amounts_valid";

ALTER TABLE "loads" ADD CONSTRAINT "loads_capacity_valid" CHECK ("capacity_kg" IS NULL OR "capacity_kg" > 0) NOT VALID;
ALTER TABLE "loads" VALIDATE CONSTRAINT "loads_capacity_valid";

ALTER TABLE "customers" ADD CONSTRAINT "customers_terms_valid"
  CHECK (("credit_limit" IS NULL OR "credit_limit" >= 0)
     AND ("payment_due_days" IS NULL OR ("payment_due_days" >= 0 AND "payment_due_days" <= 365))
     AND ("air_shipping_rate_per_kg" IS NULL OR "air_shipping_rate_per_kg" > 0)
     AND ("sea_shipping_rate_per_kg" IS NULL OR "sea_shipping_rate_per_kg" > 0)) NOT VALID;
ALTER TABLE "customers" VALIDATE CONSTRAINT "customers_terms_valid";

ALTER TABLE "drivers" ADD CONSTRAINT "drivers_earning_valid" CHECK ("default_delivery_earning" IS NULL OR "default_delivery_earning" >= 0) NOT VALID;
ALTER TABLE "drivers" VALIDATE CONSTRAINT "drivers_earning_valid";

ALTER TABLE "deliveries" ADD CONSTRAINT "deliveries_earning_valid" CHECK ("driver_earning_amount" IS NULL OR "driver_earning_amount" >= 0) NOT VALID;
ALTER TABLE "deliveries" VALIDATE CONSTRAINT "deliveries_earning_valid";

ALTER TABLE "pricing_rules" ADD CONSTRAINT "pricing_rules_rate_valid" CHECK ("rate_per_kg" > 0) NOT VALID;
ALTER TABLE "pricing_rules" VALIDATE CONSTRAINT "pricing_rules_rate_valid";
