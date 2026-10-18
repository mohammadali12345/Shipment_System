# Functionality freeze

**Date:** 2026-10-02  
**Scope:** SHIP ERP — business modules, accounting, offline, roles, exports, known limits.

After this date, do not refactor working behavior except for confirmed production bugs.

## Frozen business modules

| Module | Route / area | Notes |
|--------|----------------|-------|
| Customers | `/customers` | CRUD, balances, import, XLSX export |
| Turkey Receiving | `/turkey-receiving` | Receiving → shipment pipeline start |
| Shipments | `/shipments` | Air/sea, pricing, load assignment |
| Loads | `/loads` | Lifecycle through arrival |
| Deliveries & Collections | `/deliveries` | Driver mode, collection recording |
| Accounts / Ledger | `/accounts` | Statements, transfers, settlements entry |
| Debts | `/debts` | Dedicated debts XLSX (not customer export) |
| Merchants | `/merchants` | Charges, payments, statements |
| Employees & Advances | `/employees` | Cashbox-linked advances/repayments |
| Expenses | `/expenses` | Office-tagged, load-linked |
| Cashboxes | `/cashboxes` | Internal Turkey/Lebanon USD |
| Settlements | `/settlements` | Account settlement history (no list XLSX — use ledger/report) |
| Reports | `/reports` | Including **Company Profit** |
| Import Center | `/import-center` | Customers, merchants, receivings, shipments, loads |
| Settings | `/settings` | Owner/admin configuration |
| System Flow | `/system-flow` | Read-only operational map |

## Accounting rules

See [COMPANY_ACCOUNTING_RULES.md](./COMPANY_ACCOUNTING_RULES.md).

- Shipping revenue = **company revenue** (collections), per currency.
- Turkey / Lebanon = **expense centers only**; never allocate shipping revenue to offices.
- Company profit = revenue − total expenses, **never mix currencies**.

## Offline rules

- Optional offline queue (Settings → Offline & Sync): **customer create** and **receiving create** only.
- Form drafts: `customer-new`, `receiving-new` in `localStorage`; cleared on successful online create or after successful sync.
- Financial operations (collections, expenses, payments, settlements, transfers, ledger) require live API.
- Sync uses `clientMutationId` and dependency ordering (customer before receiving); failed sync retains queue rows.

## Role rules

- **OWNER / ADMIN:** Full settings, imports, finance, reports.
- **FINANCE:** Accounts, expenses, collections, reports (no destructive settings).
- **TURKEY_OPERATIONS / LEBANON_OPERATIONS:** Scoped operations and office-filtered expenses.
- **DRIVER:** Deliveries driver UI, status updates; collections where permitted.

Permissions enforced server-side via `requirePermission`.

## Exports (XLSX where listed)

Operational list pages: Customers, Receivings, Shipments, Loads, Deliveries, Collections (section export), Debts, Expenses, Accounts (ledger), Reports. Merchants use account statement export. Settlements: use account ledger or reports — no separate settlements workbook.

Exports respect current search/filters/date/currency/office/role scoping supported by each API.

## External integrations

- None required for core operation in freeze build (local PostgreSQL + API + Vite SPA).
- PDF documents generated server-side (receipts, manifests, statements).

## Known non-blocking limitations

- Per-office **revenue** split not modeled; see accounting rules above.
- Settings: goods types / airports — add-only UI chips; areas support add/edit/activate/deactivate (no delete).
- Test data cleanup script: dry-run + limited employee delete; customer cascade delete not automated.
- Export row cap enforced server-side (`MAX_EXPORT_ROWS`).

## Regression baseline

Before production deploy, re-run: server tests, frontend build, Playwright smoke + business-flow + offline + offline-drafts.
