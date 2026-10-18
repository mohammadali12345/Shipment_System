-- Saved customer invoices. Additive only. A saved invoice can never be changed or deleted.
CREATE TABLE "invoices" (
    "id" UUID NOT NULL,
    "invoice_number" TEXT NOT NULL,
    "customer_id" UUID NOT NULL,
    "shipment_ids" UUID[],
    "currency_code" TEXT NOT NULL,
    "total_amount" DECIMAL(18,2) NOT NULL,
    "remaining_amount" DECIMAL(18,2) NOT NULL,
    "snapshot" JSONB NOT NULL,
    "issued_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "issued_by_id" UUID NOT NULL,
    "client_mutation_id" TEXT,
    CONSTRAINT "invoices_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "invoices_invoice_number_key" ON "invoices"("invoice_number");
CREATE UNIQUE INDEX "invoices_client_mutation_id_key" ON "invoices"("client_mutation_id");
CREATE INDEX "invoices_customer_id_idx" ON "invoices"("customer_id");

ALTER TABLE "invoices" ADD CONSTRAINT "invoices_customer_id_fkey" FOREIGN KEY ("customer_id") REFERENCES "customers"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "invoices" ADD CONSTRAINT "invoices_issued_by_id_fkey" FOREIGN KEY ("issued_by_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- A saved invoice is a record of what the customer was shown: no edits, no deletes.
CREATE FUNCTION "invoices_are_permanent"() RETURNS trigger AS $$
BEGIN
  RAISE EXCEPTION 'Saved invoices cannot be changed or deleted.';
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER "invoices_no_update_delete"
BEFORE UPDATE OR DELETE ON "invoices"
FOR EACH ROW EXECUTE FUNCTION "invoices_are_permanent"();
