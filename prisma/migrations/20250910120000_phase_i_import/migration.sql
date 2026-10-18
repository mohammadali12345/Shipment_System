-- Phase I: Import pipeline models

-- AlterEnum AuditAction
ALTER TYPE "AuditAction" ADD VALUE IF NOT EXISTS 'IMPORT';

-- AlterEnum LedgerReferenceType
ALTER TYPE "LedgerReferenceType" ADD VALUE IF NOT EXISTS 'IMPORT';

-- CreateEnum
CREATE TYPE "ImportJobStatus" AS ENUM ('UPLOADED', 'VALIDATING', 'PREVIEW_READY', 'FAILED_VALIDATION', 'IMPORTING', 'COMPLETED', 'FAILED', 'CANCELLED');
CREATE TYPE "ImportEntityType" AS ENUM ('CUSTOMERS', 'MERCHANTS', 'RECEIVINGS', 'SHIPMENTS', 'LOADS', 'OPENING_BALANCES', 'EXPENSES', 'TRANSFERS', 'WRITE_OFFS');
CREATE TYPE "ImportSourceFormat" AS ENUM ('CSV', 'XLSX');
CREATE TYPE "ImportIssueSeverity" AS ENUM ('ERROR', 'WARNING');
CREATE TYPE "ImportPreviewClassification" AS ENUM ('NEW', 'MATCHED_EXISTING', 'POSSIBLE_DUPLICATE', 'INVALID', 'SKIPPED');

-- CreateTable
CREATE TABLE "import_jobs" (
    "id" UUID NOT NULL,
    "entity_type" "ImportEntityType" NOT NULL,
    "file_name" TEXT NOT NULL,
    "file_hash" VARCHAR(64) NOT NULL,
    "file_size" INTEGER NOT NULL,
    "source_format" "ImportSourceFormat" NOT NULL,
    "status" "ImportJobStatus" NOT NULL DEFAULT 'UPLOADED',
    "uploaded_by_id" UUID NOT NULL,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "validated_at" TIMESTAMPTZ,
    "committed_at" TIMESTAMPTZ,
    "total_rows" INTEGER NOT NULL DEFAULT 0,
    "valid_rows" INTEGER NOT NULL DEFAULT 0,
    "warning_rows" INTEGER NOT NULL DEFAULT 0,
    "invalid_rows" INTEGER NOT NULL DEFAULT 0,
    "inserted_rows" INTEGER NOT NULL DEFAULT 0,
    "updated_rows" INTEGER NOT NULL DEFAULT 0,
    "skipped_rows" INTEGER NOT NULL DEFAULT 0,
    "duplicate_rows" INTEGER NOT NULL DEFAULT 0,
    "metadata" JSONB NOT NULL DEFAULT '{}',
    "error_summary" TEXT,
    "commit_token" UUID,

    CONSTRAINT "import_jobs_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "import_issues" (
    "id" UUID NOT NULL,
    "import_job_id" UUID NOT NULL,
    "row_number" INTEGER NOT NULL,
    "severity" "ImportIssueSeverity" NOT NULL,
    "column_name" TEXT,
    "field_key" TEXT,
    "message" TEXT NOT NULL,
    "source_value" TEXT,
    "classification" "ImportPreviewClassification",
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "import_issues_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "import_mapping_templates" (
    "id" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "entity_type" "ImportEntityType" NOT NULL,
    "mapping" JSONB NOT NULL,
    "created_by_id" UUID NOT NULL,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ NOT NULL,

    CONSTRAINT "import_mapping_templates_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "import_jobs_commit_token_key" ON "import_jobs"("commit_token");
CREATE INDEX "import_jobs_file_hash_idx" ON "import_jobs"("file_hash");
CREATE INDEX "import_jobs_status_created_at_idx" ON "import_jobs"("status", "created_at");
CREATE INDEX "import_issues_import_job_id_row_number_idx" ON "import_issues"("import_job_id", "row_number");
CREATE INDEX "import_mapping_templates_entity_type_idx" ON "import_mapping_templates"("entity_type");

ALTER TABLE "import_jobs" ADD CONSTRAINT "import_jobs_uploaded_by_id_fkey" FOREIGN KEY ("uploaded_by_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "import_issues" ADD CONSTRAINT "import_issues_import_job_id_fkey" FOREIGN KEY ("import_job_id") REFERENCES "import_jobs"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "import_mapping_templates" ADD CONSTRAINT "import_mapping_templates_created_by_id_fkey" FOREIGN KEY ("created_by_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
