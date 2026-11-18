-- Add whatsappNotifiedAt to shipments so staff can confirm dispatch notifications,
-- consistent with the same field on receivings, customer_orders, and merchant_orders.
ALTER TABLE "shipments"
  ADD COLUMN IF NOT EXISTS "whatsapp_notified_at" TIMESTAMPTZ;
