-- A receiving linked to a merchant order always counts for that merchant order's customer order, whatever writes the
-- row (the app, an import, a manual fix). Additive: a trigger only; no existing row is changed.
CREATE OR REPLACE FUNCTION receivings_order_follows_merchant_order() RETURNS trigger AS $$
BEGIN
  IF NEW.merchant_order_id IS NOT NULL THEN
    SELECT mo.customer_order_id INTO NEW.customer_order_id FROM merchant_orders mo WHERE mo.id = NEW.merchant_order_id;
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS receivings_order_follows_merchant_order ON receivings;
CREATE TRIGGER receivings_order_follows_merchant_order
  BEFORE INSERT OR UPDATE OF merchant_order_id ON receivings
  FOR EACH ROW EXECUTE FUNCTION receivings_order_follows_merchant_order();
