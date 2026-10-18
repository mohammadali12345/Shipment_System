ALTER TABLE "customers" ADD COLUMN IF NOT EXISTS "client_mutation_id" TEXT;
CREATE UNIQUE INDEX IF NOT EXISTS "customers_client_mutation_id_key" ON "customers"("client_mutation_id");
