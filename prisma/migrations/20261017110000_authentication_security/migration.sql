-- Authentication security (Phase 2). Additive only: no existing user, password or record is changed.
ALTER TYPE "AuditAction" ADD VALUE 'LOGIN';
ALTER TYPE "AuditAction" ADD VALUE 'LOGIN_FAILED';
ALTER TYPE "AuditAction" ADD VALUE 'LOGOUT';
ALTER TYPE "AuditAction" ADD VALUE 'PASSWORD_CHANGE';
ALTER TYPE "AuditAction" ADD VALUE 'PASSWORD_RESET';
ALTER TYPE "AuditAction" ADD VALUE 'ACCOUNT_LOCKED';
ALTER TYPE "AuditAction" ADD VALUE 'ACCOUNT_UNLOCKED';
ALTER TYPE "AuditAction" ADD VALUE 'SESSION_REVOKED';
ALTER TYPE "AuditAction" ADD VALUE 'PERMISSION_CHANGE';

ALTER TABLE "users" ADD COLUMN "must_change_password" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "users" ADD COLUMN "failed_login_count" INTEGER NOT NULL DEFAULT 0;
ALTER TABLE "users" ADD COLUMN "locked_until" TIMESTAMPTZ;
ALTER TABLE "users" ADD COLUMN "password_changed_at" TIMESTAMPTZ;

CREATE TABLE "user_sessions" (
    "id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "last_seen_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "expires_at" TIMESTAMPTZ NOT NULL,
    "revoked_at" TIMESTAMPTZ,
    "revoked_reason" TEXT,
    "ip" TEXT,
    "user_agent" TEXT,
    CONSTRAINT "user_sessions_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "user_sessions_user_id_revoked_at_idx" ON "user_sessions"("user_id", "revoked_at");
ALTER TABLE "user_sessions" ADD CONSTRAINT "user_sessions_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- A delivery that is Assigned or Out for Delivery always has a driver; a Ready delivery has none.
-- (Existing rows already satisfy this; the migration stops if any row does not.)
ALTER TABLE "deliveries" ADD CONSTRAINT "deliveries_driver_matches_status"
  CHECK (("delivery_status" NOT IN ('ASSIGNED', 'OUT_FOR_DELIVERY') OR "driver_id" IS NOT NULL)
     AND ("delivery_status" <> 'READY' OR "driver_id" IS NULL)) NOT VALID;
ALTER TABLE "deliveries" VALIDATE CONSTRAINT "deliveries_driver_matches_status";
