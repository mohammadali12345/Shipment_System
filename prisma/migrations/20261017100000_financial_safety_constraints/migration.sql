-- Financial safety net (Phase 1). Additive only: no existing row is changed.
-- These rules repeat in the database what the application already promises, so a bug or a
-- simultaneous request can never post the same event twice or store an impossible amount.
-- If any existing row breaks a rule this migration STOPS with a message instead of changing data.

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM ledger_entries WHERE type = 'SHIPPING_CHARGE' AND reference_id IS NOT NULL GROUP BY account_id, reference_id HAVING count(*) > 1) THEN
    RAISE EXCEPTION 'Stopped: a shipment has more than one shipping charge on the same account. Review before migrating.';
  END IF;
  IF EXISTS (SELECT 1 FROM ledger_entries WHERE reference_type = 'RECEIVING' AND type IN ('GOODS_CHARGE','COMMISSION') AND reference_id IS NOT NULL GROUP BY account_id, reference_id, type HAVING count(*) > 1) THEN
    RAISE EXCEPTION 'Stopped: a receiving has goods or commission posted twice on the same account. Review before migrating.';
  END IF;
  IF EXISTS (SELECT 1 FROM ledger_entries WHERE reference_type = 'COLLECTION' AND type = 'COLLECTION' AND reference_id IS NOT NULL GROUP BY account_id, reference_id HAVING count(*) > 1) THEN
    RAISE EXCEPTION 'Stopped: a collection is posted twice on the same account. Review before migrating.';
  END IF;
END $$;

-- One posting per business event and account.
CREATE UNIQUE INDEX "ux_ledger_shipping_charge" ON "ledger_entries" ("account_id", "reference_id")
  WHERE "type" = 'SHIPPING_CHARGE' AND "reference_id" IS NOT NULL;
CREATE UNIQUE INDEX "ux_ledger_goods_and_commission" ON "ledger_entries" ("account_id", "reference_id", "type")
  WHERE "reference_type" = 'RECEIVING' AND "type" IN ('GOODS_CHARGE', 'COMMISSION') AND "reference_id" IS NOT NULL;
CREATE UNIQUE INDEX "ux_ledger_collection" ON "ledger_entries" ("account_id", "reference_id")
  WHERE "reference_type" = 'COLLECTION' AND "type" = 'COLLECTION' AND "reference_id" IS NOT NULL;

-- Impossible amounts are refused by the database itself. Each rule is added NOT VALID and then
-- validated, so existing rows are checked and the migration stops if any row breaks it.
ALTER TABLE "ledger_entries" ADD CONSTRAINT "ledger_amounts_valid"
  CHECK ("debit" >= 0 AND "credit" >= 0 AND (("debit" > 0 AND "credit" = 0) OR ("credit" > 0 AND "debit" = 0))) NOT VALID;
ALTER TABLE "ledger_entries" VALIDATE CONSTRAINT "ledger_amounts_valid";

ALTER TABLE "deliveries" ADD CONSTRAINT "deliveries_collected_within_due"
  CHECK ("amount_collected" >= 0 AND "amount_collected" <= "amount_due") NOT VALID;
ALTER TABLE "deliveries" VALIDATE CONSTRAINT "deliveries_collected_within_due";

ALTER TABLE "collections" ADD CONSTRAINT "collections_amount_positive" CHECK ("amount" > 0) NOT VALID;
ALTER TABLE "collections" VALIDATE CONSTRAINT "collections_amount_positive";

ALTER TABLE "expenses" ADD CONSTRAINT "expenses_amount_positive" CHECK ("amount" > 0) NOT VALID;
ALTER TABLE "expenses" VALIDATE CONSTRAINT "expenses_amount_positive";

ALTER TABLE "transfers" ADD CONSTRAINT "transfers_amount_positive" CHECK ("amount" > 0) NOT VALID;
ALTER TABLE "transfers" VALIDATE CONSTRAINT "transfers_amount_positive";

ALTER TABLE "receivings" ADD CONSTRAINT "receivings_commission_valid"
  CHECK ("goods_commission_amount" IS NULL OR "goods_commission_amount" >= 0) NOT VALID;
ALTER TABLE "receivings" VALIDATE CONSTRAINT "receivings_commission_valid";
