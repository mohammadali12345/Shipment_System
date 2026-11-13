-- SKY CARGO: Customer Orders + Merchant Orders
-- New models, new FKs, and extended fields on receivings/shipments.
-- Existing constraints and indexes from prior migrations are left untouched.

-- ── Enums ────────────────────────────────────────────────────────────────────

CREATE TYPE "CustomerOrderStatus" AS ENUM (
  'OPEN', 'IN_PROGRESS', 'FULLY_RECEIVED',
  'PARTIALLY_SHIPPED', 'SHIPPED', 'COMPLETED', 'CANCELLED'
);

CREATE TYPE "MerchantOrderStatus" AS ENUM (
  'PENDING', 'PARTIALLY_RECEIVED', 'RECEIVED',
  'ASSIGNED_TO_SHIPMENT', 'SHIPPED'
);

-- ── New columns on existing tables ───────────────────────────────────────────

ALTER TABLE "receivings" ADD COLUMN "merchant_order_id" UUID;
ALTER TABLE "shipments"  ADD COLUMN "customer_order_id" UUID;

-- ── customer_orders ──────────────────────────────────────────────────────────

CREATE TABLE "customer_orders" (
  "id"                       UUID          NOT NULL,
  "order_number"             TEXT          NOT NULL,
  "customer_id"              UUID          NOT NULL,
  "description"              TEXT          NOT NULL,
  "estimated_goods_value"    DECIMAL(18,2),
  "confirmed_goods_value"    DECIMAL(18,2),
  "goods_currency_id"        UUID,
  "expected_completion_date" DATE,
  "notes"                    TEXT,
  "internal_notes"           TEXT,
  "status"                   "CustomerOrderStatus" NOT NULL DEFAULT 'OPEN',
  "paymentStatus"            "PaymentStatus"       NOT NULL DEFAULT 'UNPAID',
  "deposit_collected"        DECIMAL(18,2) NOT NULL DEFAULT 0,
  "whatsapp_notified_at"     TIMESTAMPTZ,
  "created_by_id"            UUID          NOT NULL,
  "created_at"               TIMESTAMPTZ   NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at"               TIMESTAMPTZ   NOT NULL,
  "client_mutation_id"       TEXT,
  CONSTRAINT "customer_orders_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "customer_orders_order_number_key"       ON "customer_orders"("order_number");
CREATE UNIQUE INDEX "customer_orders_client_mutation_id_key" ON "customer_orders"("client_mutation_id");
CREATE INDEX        "customer_orders_customer_id_idx"        ON "customer_orders"("customer_id");
CREATE INDEX        "customer_orders_status_idx"             ON "customer_orders"("status");
CREATE INDEX        "customer_orders_expected_completion_date_idx" ON "customer_orders"("expected_completion_date");

-- ── merchant_orders ──────────────────────────────────────────────────────────

CREATE TABLE "merchant_orders" (
  "id"                    UUID                  NOT NULL,
  "merchant_order_number" TEXT                  NOT NULL,
  "customer_order_id"     UUID                  NOT NULL,
  "customer_id"           UUID                  NOT NULL,
  "merchant_id"           UUID                  NOT NULL,
  "description"           TEXT,
  "estimated_goods_value" DECIMAL(18,2),
  "confirmed_goods_value" DECIMAL(18,2),
  "goods_currency_id"     UUID,
  "expected_arrival_date" DATE,
  "actual_arrival_date"   DATE,
  "status"                "MerchantOrderStatus" NOT NULL DEFAULT 'PENDING',
  "notes"                 TEXT,
  "whatsapp_notified_at"  TIMESTAMPTZ,
  "created_by_id"         UUID                  NOT NULL,
  "created_at"            TIMESTAMPTZ           NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at"            TIMESTAMPTZ           NOT NULL,
  CONSTRAINT "merchant_orders_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "merchant_orders_merchant_order_number_key" ON "merchant_orders"("merchant_order_number");
CREATE INDEX        "merchant_orders_customer_order_id_idx"     ON "merchant_orders"("customer_order_id");
CREATE INDEX        "merchant_orders_customer_id_idx"           ON "merchant_orders"("customer_id");
CREATE INDEX        "merchant_orders_merchant_id_idx"           ON "merchant_orders"("merchant_id");
CREATE INDEX        "merchant_orders_status_idx"                ON "merchant_orders"("status");
CREATE INDEX        "merchant_orders_expected_arrival_date_idx" ON "merchant_orders"("expected_arrival_date");

-- ── Indexes on extended columns ───────────────────────────────────────────────

CREATE INDEX "receivings_merchant_order_id_idx" ON "receivings"("merchant_order_id");
CREATE INDEX "shipments_customer_order_id_idx"  ON "shipments"("customer_order_id");

-- ── Foreign keys ──────────────────────────────────────────────────────────────

ALTER TABLE "customer_orders"
  ADD CONSTRAINT "customer_orders_customer_id_fkey"
    FOREIGN KEY ("customer_id") REFERENCES "customers"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  ADD CONSTRAINT "customer_orders_goods_currency_id_fkey"
    FOREIGN KEY ("goods_currency_id") REFERENCES "currencies"("id") ON DELETE SET NULL ON UPDATE CASCADE,
  ADD CONSTRAINT "customer_orders_created_by_id_fkey"
    FOREIGN KEY ("created_by_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "merchant_orders"
  ADD CONSTRAINT "merchant_orders_customer_order_id_fkey"
    FOREIGN KEY ("customer_order_id") REFERENCES "customer_orders"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  ADD CONSTRAINT "merchant_orders_customer_id_fkey"
    FOREIGN KEY ("customer_id") REFERENCES "customers"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  ADD CONSTRAINT "merchant_orders_merchant_id_fkey"
    FOREIGN KEY ("merchant_id") REFERENCES "merchants"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  ADD CONSTRAINT "merchant_orders_goods_currency_id_fkey"
    FOREIGN KEY ("goods_currency_id") REFERENCES "currencies"("id") ON DELETE SET NULL ON UPDATE CASCADE,
  ADD CONSTRAINT "merchant_orders_created_by_id_fkey"
    FOREIGN KEY ("created_by_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "receivings"
  ADD CONSTRAINT "receivings_merchant_order_id_fkey"
    FOREIGN KEY ("merchant_order_id") REFERENCES "merchant_orders"("id") ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "shipments"
  ADD CONSTRAINT "shipments_customer_order_id_fkey"
    FOREIGN KEY ("customer_order_id") REFERENCES "customer_orders"("id") ON DELETE SET NULL ON UPDATE CASCADE;
