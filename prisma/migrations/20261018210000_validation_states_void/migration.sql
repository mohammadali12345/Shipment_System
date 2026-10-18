-- Phase 4 (part 2): delivery exceptions, "No goods value", weights, invoice void.
-- New columns are empty for existing rows. The only existing data touched: receivings and shipments whose goods
-- value is already 0 are flagged "No goods value" (their value stays 0, nothing else changes) so they satisfy the
-- new rule instead of being rejected or deleted.

-- ── Delivery exceptions (Delayed, Rescheduled, Cancelled, Returned) ─────────────────────────────────────────────
ALTER TABLE "deliveries" ADD COLUMN "exception_at" TIMESTAMPTZ,
ADD COLUMN "exception_reason" TEXT,
ADD COLUMN "rescheduled_for" DATE;

ALTER TABLE "deliveries" DROP CONSTRAINT "deliveries_driver_matches_status";
ALTER TABLE "deliveries" ADD CONSTRAINT "deliveries_driver_matches_status"
  CHECK (("delivery_status" NOT IN ('ASSIGNED', 'OUT_FOR_DELIVERY', 'DELAYED', 'RESCHEDULED') OR "driver_id" IS NOT NULL)
     AND ("delivery_status" <> 'READY' OR "driver_id" IS NULL)) NOT VALID;
ALTER TABLE "deliveries" VALIDATE CONSTRAINT "deliveries_driver_matches_status";

-- A held, moved, cancelled or returned delivery always says why; a rescheduled one always has its new day.
ALTER TABLE "deliveries" ADD CONSTRAINT "deliveries_exception_rules"
  CHECK (("delivery_status" NOT IN ('DELAYED', 'RESCHEDULED', 'CANCELLED', 'RETURNED') OR length(btrim(coalesce("exception_reason", ''))) >= 3)
     AND ("delivery_status" <> 'RESCHEDULED' OR "rescheduled_for" IS NOT NULL)) NOT VALID;
ALTER TABLE "deliveries" VALIDATE CONSTRAINT "deliveries_exception_rules";

-- ── "No goods value" and weights ────────────────────────────────────────────────────────────────────────────────
ALTER TABLE "receivings" ADD COLUMN "no_goods_value" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "shipments" ADD COLUMN "no_goods_value" BOOLEAN NOT NULL DEFAULT false;

UPDATE "receivings" SET "no_goods_value" = true WHERE "goods_invoice_value" = 0;
UPDATE "shipments" SET "no_goods_value" = true WHERE "goods_value" = 0;

ALTER TABLE "receivings" ADD CONSTRAINT "receivings_goods_value_rule"
  CHECK ("goods_invoice_value" >= 0 AND ("goods_invoice_value" > 0 OR "no_goods_value") AND (NOT "no_goods_value" OR "goods_invoice_value" = 0)) NOT VALID;
ALTER TABLE "receivings" VALIDATE CONSTRAINT "receivings_goods_value_rule";
ALTER TABLE "shipments" ADD CONSTRAINT "shipments_goods_value_rule"
  CHECK ("goods_value" >= 0 AND ("goods_value" > 0 OR "no_goods_value") AND (NOT "no_goods_value" OR "goods_value" = 0)) NOT VALID;
ALTER TABLE "shipments" VALIDATE CONSTRAINT "shipments_goods_value_rule";

ALTER TABLE "receivings" ADD CONSTRAINT "receivings_weight_positive" CHECK ("weight_kg" > 0) NOT VALID;
ALTER TABLE "receivings" VALIDATE CONSTRAINT "receivings_weight_positive";
ALTER TABLE "shipments" ADD CONSTRAINT "shipments_weight_positive" CHECK ("weight_kg" > 0) NOT VALID;
ALTER TABLE "shipments" VALIDATE CONSTRAINT "shipments_weight_positive";

-- ── Invoice void ────────────────────────────────────────────────────────────────────────────────────────────────
-- The invoice itself stays untouched (its permanence trigger is unchanged). Voiding adds one record; an invoice
-- issued as a replacement points back at the voided one.
ALTER TABLE "invoices" ADD COLUMN "replaces_invoice_id" UUID;
CREATE UNIQUE INDEX "invoices_replaces_invoice_id_key" ON "invoices"("replaces_invoice_id");
ALTER TABLE "invoices" ADD CONSTRAINT "invoices_replaces_invoice_id_fkey" FOREIGN KEY ("replaces_invoice_id") REFERENCES "invoices"("id") ON DELETE SET NULL ON UPDATE CASCADE;

CREATE TABLE "invoice_voids" (
    "id" UUID NOT NULL,
    "invoice_id" UUID NOT NULL,
    "reason" TEXT NOT NULL,
    "voided_by_id" UUID NOT NULL,
    "voided_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "invoice_voids_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "invoice_voids_reason_present" CHECK (length(btrim("reason")) >= 3)
);
CREATE UNIQUE INDEX "invoice_voids_invoice_id_key" ON "invoice_voids"("invoice_id");
ALTER TABLE "invoice_voids" ADD CONSTRAINT "invoice_voids_invoice_id_fkey" FOREIGN KEY ("invoice_id") REFERENCES "invoices"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "invoice_voids" ADD CONSTRAINT "invoice_voids_voided_by_id_fkey" FOREIGN KEY ("voided_by_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- A void record is itself permanent: no edit, no delete (a void cannot be undone; issue a new invoice instead).
CREATE FUNCTION "invoice_voids_are_permanent"() RETURNS trigger AS $$
BEGIN
  RAISE EXCEPTION 'A void record cannot be changed or deleted.';
END;
$$ LANGUAGE plpgsql;
CREATE TRIGGER "invoice_voids_no_update_delete"
BEFORE UPDATE OR DELETE ON "invoice_voids"
FOR EACH ROW EXECUTE FUNCTION "invoice_voids_are_permanent"();

-- ── Housekeeping: same foreign key, the name the schema expects; indexes the schema now declares ───────────────
ALTER TABLE "ledger_entries" RENAME CONSTRAINT "ledger_entries_reverses_entry_fkey" TO "ledger_entries_reverses_entry_id_fkey";
