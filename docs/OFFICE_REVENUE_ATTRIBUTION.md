# Office revenue attribution (Turkey / Lebanon)

> **Frozen decision (2026-10-02):** Shipping revenue is **company revenue**; Turkey and Lebanon are **expense centers only**. See [COMPANY_ACCOUNTING_RULES.md](./COMPANY_ACCOUNTING_RULES.md) and [FUNCTIONALITY_FREEZE.md](./FUNCTIONALITY_FREEZE.md). The sections below are historical context from before that decision.

## Current state

- **Expenses** have a reliable `office` field (`TURKEY`, `LEBANON`, `COMPANY`) and are reported in **Turkey / Lebanon Expenses** (`regional-expenses`).
- **Shipping revenue** is recorded on customer accounts via shipments, receivings, and collections. There is **no** `office` (or equivalent) on shipments, collections, or customer ledger entries that maps cash or revenue to Turkey vs Lebanon.
- **Collections** happen in Lebanon (driver delivery) but are not tagged with an office on the ledger row.
- **Turkey operations** create receivables (shipping charges) but those charges are not stored with an office dimension.

## Conclusion

**Reliable per-office revenue split is not available in the current model.** Implementing Turkey/Lebanon/ALL revenue nets without a new business rule would require inventing attribution (e.g. assuming all shipping revenue belongs to Lebanon because collection happens there, or all to Turkey because receiving happens there).

## Decision needed from owner

Choose one (or define a hybrid):

1. **Revenue follows collection office** — attribute shipping/collection credits to **Lebanon** when collected on delivery; pre-collection receivable stays unallocated or in a suspense bucket.
2. **Revenue follows origin office** — attribute shipping charges to **Turkey** at shipment/receiving time; Lebanon only sees expenses and cash movement.
3. **Split rule** — e.g. X% Turkey / Y% Lebanon per shipment method, customer, or load.
4. **Company-only revenue** — keep revenue at **ALL** / company level; only split **expenses** by office (current reports).

Once decided, add an explicit field or allocation table and backfill rules for historical rows — do not infer silently from geography alone.
