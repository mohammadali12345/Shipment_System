-- Admin-managed expense categories. Additive only: no existing expense is changed.
CREATE TABLE "expense_categories" (
    "id" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "key" "ExpenseCategory",
    "active" BOOLEAN NOT NULL DEFAULT true,
    "sort_order" INTEGER NOT NULL DEFAULT 0,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "expense_categories_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "expense_categories_key_key" ON "expense_categories"("key");
CREATE UNIQUE INDEX "expense_categories_name_lower_key" ON "expense_categories"(lower("name"));

ALTER TABLE "expenses" ADD COLUMN "category_id" UUID;
ALTER TABLE "expenses" ADD CONSTRAINT "expenses_category_id_fkey" FOREIGN KEY ("category_id") REFERENCES "expense_categories"("id") ON DELETE SET NULL ON UPDATE CASCADE;

INSERT INTO "expense_categories" ("id", "name", "key", "active", "sort_order") VALUES
  (gen_random_uuid(), 'International Freight', 'INTERNATIONAL_FREIGHT', true, 0),
  (gen_random_uuid(), 'Turkey Trucking', 'TURKEY_TRUCKING', true, 10),
  (gen_random_uuid(), 'Customs', 'CUSTOMS', true, 20),
  (gen_random_uuid(), 'Airway Bill', 'AIRWAY_BILL', true, 30),
  (gen_random_uuid(), 'Driver Cost', 'DRIVER_COST', true, 40),
  (gen_random_uuid(), 'Packaging', 'PACKAGING', true, 50),
  (gen_random_uuid(), 'Handling', 'HANDLING', true, 60),
  (gen_random_uuid(), 'Tape', 'TAPE', true, 70),
  (gen_random_uuid(), 'Warehouse', 'WAREHOUSE', true, 80),
  (gen_random_uuid(), 'Maintenance', 'MAINTENANCE', true, 90),
  (gen_random_uuid(), 'Miscellaneous', 'MISCELLANEOUS', true, 100),
  (gen_random_uuid(), 'Other', 'OTHER', true, 110);
