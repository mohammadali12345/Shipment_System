# Company accounting rules (frozen)

## Shipping revenue

- **Shipping revenue is company revenue** — not allocated to Turkey or Lebanon offices.
- In reports, **company revenue** for a period is the sum of **delivery collections** (`Collection.amount`) in that date range, **per currency**.
- Unpaid shipping remains on customer receivables until collected; it is not counted as revenue until collection.

## Offices (cost centers)

- **Turkey** and **Lebanon** are **expense / cost centers** only (`Expense.office`).
- Turkey and Lebanon expense totals are reported separately, per currency.
- **Do not** assign shipping revenue to Turkey or Lebanon.

## Company profit (per currency)

For each currency separately (never mix USD + LBP):

| Line | Meaning |
|------|---------|
| Company revenue | Sum of collections in range |
| Turkey expenses | Sum of expenses with `office = TURKEY` |
| Lebanon expenses | Sum of expenses with `office = LEBANON` |
| Total company expenses | Sum of all expenses in range |
| Company profit | Company revenue − total company expenses |

Example (USD only):

- Company revenue: $100  
- Turkey expenses: $20  
- Lebanon expenses: $15  
- Total expenses: $35  
- Company profit: $65  

If LBP exists, show the same structure on separate LBP rows.

## Report

Use **Reports → Company Profit** (`company-profit`) with optional date range and currency filter. Export via the report XLSX action.
