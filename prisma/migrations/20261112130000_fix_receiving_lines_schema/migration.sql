-- Align receiving_lines and shipments.receiving_line_id with Prisma schema.
-- The tables were created by hand in 20261025130000 with:
--   • DB-side id/updated_at defaults that Prisma doesn't use
--   • FKs with NO ACTION (need RESTRICT/SET NULL + CASCADE per Prisma model)
--   • A partial unique index on shipments.receiving_line_id (Prisma needs full)

-- ── receiving_lines: drop DB-side column defaults ────────────────────────────

ALTER TABLE "receiving_lines"
  ALTER COLUMN "id"         DROP DEFAULT,
  ALTER COLUMN "updated_at" DROP DEFAULT;

-- ── receiving_lines: rebuild FKs with correct ON DELETE / ON UPDATE ──────────

ALTER TABLE "receiving_lines" DROP CONSTRAINT "receiving_lines_receiving_id_fkey";
ALTER TABLE "receiving_lines"
  ADD CONSTRAINT "receiving_lines_receiving_id_fkey"
    FOREIGN KEY ("receiving_id") REFERENCES "receivings"("id")
    ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "receiving_lines" DROP CONSTRAINT "receiving_lines_customer_id_fkey";
ALTER TABLE "receiving_lines"
  ADD CONSTRAINT "receiving_lines_customer_id_fkey"
    FOREIGN KEY ("customer_id") REFERENCES "customers"("id")
    ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "receiving_lines" DROP CONSTRAINT "receiving_lines_goods_type_id_fkey";
ALTER TABLE "receiving_lines"
  ADD CONSTRAINT "receiving_lines_goods_type_id_fkey"
    FOREIGN KEY ("goods_type_id") REFERENCES "goods_types"("id")
    ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "receiving_lines" DROP CONSTRAINT "receiving_lines_goods_currency_id_fkey";
ALTER TABLE "receiving_lines"
  ADD CONSTRAINT "receiving_lines_goods_currency_id_fkey"
    FOREIGN KEY ("goods_currency_id") REFERENCES "currencies"("id")
    ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "receiving_lines" DROP CONSTRAINT "receiving_lines_merchant_id_fkey";
ALTER TABLE "receiving_lines"
  ADD CONSTRAINT "receiving_lines_merchant_id_fkey"
    FOREIGN KEY ("merchant_id") REFERENCES "merchants"("id")
    ON DELETE SET NULL ON UPDATE CASCADE;

-- ── shipments.receiving_line_id: replace partial unique index with full one ──
-- Prisma's @unique generates a non-partial (unconditional) unique index.
-- The existing partial index (WHERE receiving_line_id IS NOT NULL) is a
-- functionally equivalent but structurally different form that Prisma won't
-- recognise as its own index, causing perpetual drift.

DROP INDEX "shipments_receiving_line_id_key";

CREATE UNIQUE INDEX "shipments_receiving_line_id_key"
  ON "shipments"("receiving_line_id");
