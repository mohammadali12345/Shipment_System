# Phase I.5 — Client workbook mapping & sample migration

## Prerequisites

1. Client Excel/CSV files in `client-data/`
2. `npm run inspect:workbooks` → review `docs/client-workbook-reviews/`
3. Human verification: classify each sheet and fill target model/field in mapping tables
4. Resolve **ambiguities** before any adapter code or DB writes

## Sheet classification (pick one per sheet)

Customers · Merchants/Suppliers · Turkey Receiving · Shipments · Loads · Customer balances · Merchant balances · Driver balances · Employee advances/balances · Collections/payments · Expenses · Transfers · Write-offs/adjustments · Profit/reconciliation only · Ignore/reference-only

## Rules

- Do **not** import summary/profit cells as ledger truth; use for reconciliation compare only.
- Opening balances → ledger `ADJUSTMENT` + `referenceType: IMPORT`, per currency, `clientMutationId` for idempotency.
- Sample migration: **20–50 rows** per entity max; preview-only first.
- Non-zero reconciliation diff → **stop** (no full migration).

## Sample run checklist

1. `pg_dump` → record path in `docs/sample-migration-log.md`
2. `npm run sample:import:gate -- --check-backup ./backups/your.dump --preview-only --max-rows 50`
3. Import UI: upload → map → **Preview** (no commit)
4. After approval: commit sample only
5. Verify customers, receivings, shipments, loads, ledger, NumberSequence, audit logs

## Ambiguity log

Document open questions in `docs/client-workbook-ambiguities.md` (create when first ambiguity is found).
