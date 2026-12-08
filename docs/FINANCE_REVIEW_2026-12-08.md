# Finance review — 8 December 2026

A full check of the money paths before the client hand-over: cashboxes, driver money, delivery collections, customer
payments, transfers, expenses, income reports and data checks. Everything below was fixed and tested locally on the
isolated test database (127.0.0.1:5437). Nothing was deployed.

## Fixed

| # | Area | What was wrong | What happens now |
|---|------|----------------|------------------|
| 1 | Driver hand-over | Repaying an advance "from the cash" at hand-over posted two credits and no debit: the company lost the amount. | Refused (`ADVANCE_NOT_FROM_HANDOVER`). The driver hands over all the cash; the advance is repaid with **Advance Paid Back** on the driver's page. The field is gone from the Hand Over screen. |
| 2 | Driver hand-over | Hand-over and driver cash legs locked accounts in different orders (possible deadlock under load). | All driver accounts are locked in one fixed order. |
| 3 | Cash count | A second count could be recorded while one was waiting for approval, so approving the first would adjust the box twice. | Refused (`CASH_COUNT_PENDING`) until the waiting count is approved or rejected. |
| 4 | Transfers | A transfer could move money between a cashbox and a customer, merchant or driver account (cash appearing or vanishing without a payment). | Only cashbox ↔ cashbox, or between two accounts of the same kind. Driver money moves only by hand-over, advance or payout. The "To" picker shows only allowed accounts. |
| 5 | Transfers | The transfer fee expense stayed after the transfer was reversed, and was dated in UTC. | The fee is a non-cash expense linked to the transfer, dated on the Beirut business day, and cancelled with the transfer. |
| 6 | Income reports | A transfer fee the customer bore was counted twice as shipping income (once in the payment, again when the fee was paid). | Taken off in Company Profit, Monthly Profit, Money Overview, Dashboard, Today and the 7-day trend. |
| 7 | Expense reports | Expense date filters compared Beirut-midnight instants with a calendar-day column: the report included the previous day's expenses. | Bounds are turned into business days first (reports, expense list, office expense report, "this month", "today"). |
| 8 | Monthly profit | Months were cut at UTC midnight. | Cut at the Beirut business month. "This month" on the dashboard starts at 1st 00:00 Beirut. |
| 9 | Today's income | Summed every collection, including goods money and future-order deposits. | Shipping money only (delivery collections + shipping payments, net of reversals), less customer-borne fees. |
| 10 | Collection instruction | With FULL, goods money already taken at the door could be asked again when the account applied it to older goods first. | Goods money paid at this door is never asked again at this door; the customer's total debt is unchanged. |
| 11 | Invoices | Office money that settled shipping on a cancelled/returned delivery was not shown as paid on the invoice. | Shown as paid. |
| 12 | Shipments | A customer without an account could get waiting shipments in two currencies (the second load check-in would fail). Changing a shipment's customer skipped the currency check. | Both refused with `SHIPPING_CURRENCY_NOT_SUPPORTED`. |
| 13 | Cashbox day close | Cash recorded at the same moment as a day close could slip into the closed day; cash could be dated on a future day. | The cashbox row is locked during the date check; future days are refused (`FUTURE_DATE`). |
| 14 | Data checks | Door goods payments were reported as "collection without its ledger entry"; the checks took ~21 s on 65k ledger rows. | Goods payments counted; set-based queries plus a new ledger index: **0.6 s**. |
| 15 | Dependencies | react-router (high) and fast-uri (moderate) advisories. | Patched within their version ranges. One moderate `glob` advisory remains inside the Excel export library (not reachable from user input). |

## Verification

- Server type-check, client type-check, client unit tests (17), production build: clean.
- New test file `server/src/tests/finance-review-2026-12.integration.test.ts` (6 tests) covers fixes 3–7, 10, 12, 14.
- Full server suite on the isolated database: 73 files, 659 passed, 3 skipped (one search test made independent of leftover test data).
- Acceptance audit reset + phases 01–09: **0 FAIL**. Reconciliation: **0 problems** in every group.

## Release notes (when approved)

- One new **additive** migration: `20261208100000_ledger_reference_index` (`CREATE INDEX IF NOT EXISTS`, no data change).
- Order: backup → rehearse on a copy → `prisma migrate deploy` only (never the seed) → push `main` → Render manual deploy → Pages.
- The live database was **not** inspected: a read-only check of whether these bugs already affected live data was
  blocked by the environment. After release, run **Data checks** and the **Hand Over / Transfers** history once to look for:
  advances repaid at hand-over, transfers to non-cashbox accounts, and duplicate pending cash counts.

## Still open — owner decisions (not built)

From the acceptance audit and the October readiness report:

1. What Finance may read on orders.
2. LBP handling and exchange rates.
3. Duplicate customers (merge rules).
4. Linking another customer's merchant orders.
5. Driver compensation cap.
6. Missing / damaged parcel process.
7. Concurrent-edit warning on shared records.
8. Role-specific workspaces.
9. Database-level ledger immutability triggers.
10. Scheduled automatic backups on the host.
11. Credential rotation before go-live.
12. Office staff can mark a delivery Delivered without a collection when no instruction requires one (current approved default).
13. A manual shipping charge (`/charges`) can reference any shipment — consider restricting to the customer's own shipments.
