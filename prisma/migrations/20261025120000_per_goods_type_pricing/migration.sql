-- Add goods_type_id to pricing_rules (nullable = default rate for all goods types)
ALTER TABLE "pricing_rules" ADD COLUMN IF NOT EXISTS "goods_type_id" UUID REFERENCES "goods_types"("id");

-- Customer-specific rate overrides per goods type + method
CREATE TABLE IF NOT EXISTS "customer_pricing_exceptions" (
  "id"             UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
  "customer_id"    UUID        NOT NULL REFERENCES "customers"("id"),
  "goods_type_id"  UUID        NOT NULL REFERENCES "goods_types"("id"),
  "method"         TEXT        NOT NULL,
  "rate_per_kg"    DECIMAL(18,4) NOT NULL,
  "currency_id"    UUID        NOT NULL REFERENCES "currencies"("id"),
  "active"         BOOLEAN     NOT NULL DEFAULT true,
  "created_at"     TIMESTAMPTZ NOT NULL DEFAULT now(),
  "updated_at"     TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE ("customer_id", "goods_type_id", "method")
);
