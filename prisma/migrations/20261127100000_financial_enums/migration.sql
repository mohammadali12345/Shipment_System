-- Financial completeness (owner decisions 27 Nov 2026), part 1: new enum values only (Postgres needs them committed
-- before they can be used). Additive.
ALTER TYPE "ExpenseCategory" ADD VALUE IF NOT EXISTS 'CASH_DIFFERENCE';
ALTER TYPE "ExpenseCategory" ADD VALUE IF NOT EXISTS 'DRIVER_SHORTAGE_WRITE_OFF';
ALTER TYPE "ExpenseCategory" ADD VALUE IF NOT EXISTS 'GOODS_REFUND_WRITE_OFF';
ALTER TYPE "CashCountStatus" ADD VALUE IF NOT EXISTS 'EXPIRED';
ALTER TYPE "LedgerReferenceType" ADD VALUE IF NOT EXISTS 'DRIVER_SHORTAGE';
