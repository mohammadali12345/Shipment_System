-- Shared cartons: each customer's goods can belong to their own order (owner request 10 Dec 2026).
-- Additive: two new nullable columns, their indexes and foreign keys. No existing row is changed.
ALTER TABLE "receiving_lines" ADD COLUMN "merchant_order_id" UUID, ADD COLUMN "customer_order_id" UUID;

CREATE INDEX "receiving_lines_merchant_order_id_idx" ON "receiving_lines"("merchant_order_id");
CREATE INDEX "receiving_lines_customer_order_id_idx" ON "receiving_lines"("customer_order_id");

ALTER TABLE "receiving_lines" ADD CONSTRAINT "receiving_lines_merchant_order_id_fkey"
  FOREIGN KEY ("merchant_order_id") REFERENCES "merchant_orders"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "receiving_lines" ADD CONSTRAINT "receiving_lines_customer_order_id_fkey"
  FOREIGN KEY ("customer_order_id") REFERENCES "customer_orders"("id") ON DELETE SET NULL ON UPDATE CASCADE;
