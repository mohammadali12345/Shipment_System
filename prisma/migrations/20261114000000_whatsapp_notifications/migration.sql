-- SKY CARGO: WhatsApp Notification tracking
-- Adds a dedicated table that records every automated WABA send attempt with full
-- status lifecycle (PENDING → ATTEMPTED → ACCEPTED → DELIVERED → READ | FAILED).
-- whatsappNotifiedAt on entities remains the manual-staff-confirmation field (unchanged).

-- CreateEnum
CREATE TYPE "WhatsappStatus" AS ENUM (
  'PENDING',
  'ATTEMPTED',
  'ACCEPTED',
  'DELIVERED',
  'READ',
  'FAILED',
  'SKIPPED'
);

-- CreateTable
CREATE TABLE "whatsapp_notifications" (
    "id"             UUID        NOT NULL DEFAULT gen_random_uuid(),
    "entity_type"    TEXT        NOT NULL,
    "entity_id"      UUID        NOT NULL,
    "template_name"  TEXT        NOT NULL,
    "recipient_phone" TEXT       NOT NULL,
    "status"         "WhatsappStatus" NOT NULL DEFAULT 'PENDING',
    "waba_message_id" TEXT,
    "idempotency_key" TEXT       NOT NULL,
    "attempted_at"   TIMESTAMPTZ,
    "accepted_at"    TIMESTAMPTZ,
    "delivered_at"   TIMESTAMPTZ,
    "read_at"        TIMESTAMPTZ,
    "failed_at"      TIMESTAMPTZ,
    "error_code"     TEXT,
    "error_message"  TEXT,
    "retry_count"    INTEGER     NOT NULL DEFAULT 0,
    "next_retry_at"  TIMESTAMPTZ,
    "created_at"     TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at"     TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "whatsapp_notifications_pkey" PRIMARY KEY ("id")
);

-- CreateIndex (unique: one wamid per message, prevents duplicate-status webhook inserts)
CREATE UNIQUE INDEX "whatsapp_notifications_waba_message_id_key"
    ON "whatsapp_notifications"("waba_message_id");

-- CreateIndex (unique idempotency key: entityType:entityId:templateName)
CREATE UNIQUE INDEX "whatsapp_notifications_idempotency_key_key"
    ON "whatsapp_notifications"("idempotency_key");

-- CreateIndex (for querying notifications per entity)
CREATE INDEX "whatsapp_notifications_entity_type_entity_id_idx"
    ON "whatsapp_notifications"("entity_type", "entity_id");

-- CreateIndex (for retry queue: find FAILED / PENDING notifications whose nextRetryAt has passed)
CREATE INDEX "whatsapp_notifications_status_next_retry_at_idx"
    ON "whatsapp_notifications"("status", "next_retry_at");
