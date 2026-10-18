-- Per-user permission grants/denies (extends role templates)
ALTER TABLE "users" ADD COLUMN "permission_grants" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[];
ALTER TABLE "users" ADD COLUMN "permission_denies" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[];
