-- Add planned_driver_id to deliveries for pre-assignment before load is Ready for Delivery.
ALTER TABLE "deliveries" ADD COLUMN "planned_driver_id" UUID REFERENCES "drivers"(id) ON DELETE SET NULL;
CREATE INDEX "deliveries_planned_driver_id_idx" ON "deliveries" ("planned_driver_id");
