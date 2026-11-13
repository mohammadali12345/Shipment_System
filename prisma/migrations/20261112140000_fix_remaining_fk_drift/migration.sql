-- Final drift alignment: ON UPDATE CASCADE on hand-written FKs that defaulted
-- to NO ACTION, and removal of a stale index not defined in the Prisma schema.

-- ── pricing_rules.goods_type_id: NO ACTION → SET NULL / CASCADE ──────────────
ALTER TABLE "pricing_rules" DROP CONSTRAINT "pricing_rules_goods_type_id_fkey";
ALTER TABLE "pricing_rules"
  ADD CONSTRAINT "pricing_rules_goods_type_id_fkey"
    FOREIGN KEY ("goods_type_id") REFERENCES "goods_types"("id")
    ON DELETE SET NULL ON UPDATE CASCADE;

-- ── deliveries.planned_driver_id: SET NULL / NO ACTION → SET NULL / CASCADE ──
ALTER TABLE "deliveries" DROP CONSTRAINT "deliveries_planned_driver_id_fkey";
ALTER TABLE "deliveries"
  ADD CONSTRAINT "deliveries_planned_driver_id_fkey"
    FOREIGN KEY ("planned_driver_id") REFERENCES "drivers"("id")
    ON DELETE SET NULL ON UPDATE CASCADE;

-- ── receiving_lines: drop stale merchant_id index (not in Prisma schema) ─────
DROP INDEX "receiving_lines_merchant_id_idx";
