-- Item 7: Flexible multi-line receiving (multi-customer support)
-- Safe, additive migration with full backfill.
-- Rollback: see the comment block at the end of this file.

-- ── 1. Create receiving_lines table ──────────────────────────────────────────
CREATE TABLE IF NOT EXISTS "receiving_lines" (
  "id"                  UUID          PRIMARY KEY DEFAULT gen_random_uuid(),
  "receiving_id"        UUID          NOT NULL REFERENCES "receivings"("id"),
  "customer_id"         UUID          NOT NULL REFERENCES "customers"("id"),
  "goods_type_id"       UUID          REFERENCES "goods_types"("id"),
  "description"         TEXT,
  "pieces"              INT           NOT NULL DEFAULT 1,
  "weight_kg"           DECIMAL(12,3) NOT NULL,
  "goods_invoice_value" DECIMAL(18,2) NOT NULL DEFAULT 0,
  "no_goods_value"      BOOLEAN       NOT NULL DEFAULT FALSE,
  "goods_currency_id"   UUID          NOT NULL REFERENCES "currencies"("id"),
  "sort_order"          INT           NOT NULL DEFAULT 0,
  "created_at"          TIMESTAMPTZ   NOT NULL DEFAULT now(),
  "updated_at"          TIMESTAMPTZ   NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS "receiving_lines_receiving_id_idx" ON "receiving_lines"("receiving_id");
CREATE INDEX IF NOT EXISTS "receiving_lines_customer_id_idx"  ON "receiving_lines"("customer_id");

-- ── 2. Add receiving_line_id to shipments ────────────────────────────────────
-- This column is NULL for any shipment that predates this migration;
-- it is backfilled in step 4 below.
ALTER TABLE "shipments"
  ADD COLUMN IF NOT EXISTS "receiving_line_id" UUID REFERENCES "receiving_lines"("id");

-- Unique: one shipment per receiving line (enforced at application + DB level).
CREATE UNIQUE INDEX IF NOT EXISTS "shipments_receiving_line_id_key"
  ON "shipments"("receiving_line_id")
  WHERE "receiving_line_id" IS NOT NULL;

CREATE INDEX IF NOT EXISTS "shipments_receiving_line_id_idx" ON "shipments"("receiving_line_id");

-- ── 3. Backfill: one receiving_line per existing receiving ───────────────────
-- Idempotent: we check whether the line already exists first.
INSERT INTO "receiving_lines" (
  "id",
  "receiving_id",
  "customer_id",
  "goods_type_id",
  "pieces",
  "weight_kg",
  "goods_invoice_value",
  "no_goods_value",
  "goods_currency_id",
  "sort_order",
  "created_at",
  "updated_at"
)
SELECT
  gen_random_uuid(),
  r."id",
  r."customer_id",
  r."goods_type_id",
  r."pieces",
  r."weight_kg",
  r."goods_invoice_value",
  r."no_goods_value",
  r."goods_currency_id",
  0,
  r."created_at",
  r."updated_at"
FROM "receivings" r
WHERE NOT EXISTS (
  SELECT 1 FROM "receiving_lines" rl WHERE rl."receiving_id" = r."id"
);

-- ── 4. Backfill: link existing shipments to their new receiving_line ─────────
UPDATE "shipments" s
SET "receiving_line_id" = rl."id"
FROM "receiving_lines" rl
WHERE s."receiving_id" = rl."receiving_id"
  AND s."receiving_line_id" IS NULL;

-- ── Rollback notes (run manually if you need to undo) ────────────────────────
-- UPDATE "shipments" SET "receiving_line_id" = NULL;
-- DROP INDEX IF EXISTS "shipments_receiving_line_id_key";
-- DROP INDEX IF EXISTS "shipments_receiving_line_id_idx";
-- ALTER TABLE "shipments" DROP COLUMN IF EXISTS "receiving_line_id";
-- DROP TABLE IF EXISTS "receiving_lines";
