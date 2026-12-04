# SKY CARGO — Operations workflow (3 December 2026)

Local work on branch `feature/p0-workflow-fixes`. Nothing has been pushed, deployed or migrated outside the local test
databases. Commits: `40bc851` (server), `eb21d32` (screens), `a576f42` (goods-cost fix and tests), plus the audit
and documentation commit that adds this file.

Two new migrations must go to production with `prisma migrate deploy`, following the hosted release procedure:
`20261203100000_operations_enums`, `20261203100100_operations_depot_collection` and
`20261204100000_depot_handover_required`. All three only add things: an enum value, tables, and columns that are nullable or default to
`false`. They change no existing rows.

## 1. What each role does now

| Role | New work |
| --- | --- |
| **Turkey** | Picks the exact order and line. Sees the customer's payment status (Nothing owed / Owes money / Has credit) but no amounts. Records an **additional goods cost** (amount, reason, merchant reference, the line on a shared carton). **Corrects the actual weight** (with a reason) until the load arrives. Records the carrier and the transport reference (AWB, B/L, CMR or truck plate). Handles **LAND** loads like AIR and SEA. |
| **Lebanon / Depot** | **Depot** page: expected, verified and remaining cartons per load (for example 277 / 27 / 250 is shown as "in progress", never "verified"). Counts each shipment. Missing, damaged, extra or wrong goods become issues. Records the actual arrival date and place. **Driver board**: pre-assigns and plans the date, gets driver suggestions (advice only), reassigns with a reason, and hands goods to the driver once. Missing goods are never handed over. Takes back returned goods. |
| **Supervisor (Admin / Owner)** | Resolves or escalates depot issues and completes or reopens a verification. Sets collection instructions that lower the amount (NONE on account, or a SPECIAL amount below what is owed). This needs the `customers:override` right and a reason. |
| **Finance** | Sees every amount (Customer money strip, statement). Records payments and deposits sent by **money transfer**, with the fee and who bore it. Reverses fees, goods costs and payments from the ledger. Sees the full collection plan: shipping, goods and the instruction. |
| **Driver** | Mobile card for each stop: customer name and code, address, phones, bag number, notes, **total, already paid, to collect**, and one instruction line. No internal costs, commission or office credit. Start, Delivered, Failed, Reschedule, Return, Collect and Partial collect (only when allowed). Cannot change what is collected. Delivered is blocked until a FULL instruction is collected. |

## 2. Money rules built in

- **Transfer fees.** The customer is credited the full amount sent. The cashbox receives the amount less the fee. Whoever records the payment chooses who bore the fee:
  - **Customer:** a separate "Transfer fee" charge (ADDITIONAL_FEE).
  - **Company:** a non-cash company expense with no ledger entry.

  A fee exists once, never as both. Reversing the payment or deposit cancels its fee or voids its expense. A fee as large as the amount is refused, and so is a fee without a bearer.
- **Additional goods cost.** It applies only to goods the company funds, after the goods money is confirmed:
  - The line's customer is charged the extra as goods, with no commission.
  - The merchant is owed the extra.
  - On a shared carton the line must be chosen, so no other customer is ever charged.
  - It is posted against the adjustment itself, because the receiving's own goods charge is unique per account. Credit allocation counts it as goods funding, not as a fee.
  - It can be reversed on its own, and reversing the whole goods funding removes it too. Retries are safe because each request carries a request id.
- **Collection instruction**, chosen per delivery:
  - Default: shipping only.
  - **FULL:** shipping and the goods still owed.
  - **PARTIAL allowed.**
  - **NONE (stays on account).**
  - **SPECIAL amount.**

  The driver always sees one amount. A payment made at the office after the driver was assigned lowers it straight away, and it never goes below zero. Goods money collected at the door is posted as a goods PAYMENT, and the shipping part as the delivery COLLECTION. Goods money counts only when it is in the delivery's currency. An instruction moves no money.
- **Weight correction.** Allowed until arrival. The shipment is re-priced at its own rate and the change is audited. It is refused once the load has arrived, a delivery or collection exists, or the shipment is on a live invoice. From then on Finance uses a credit note or an additional fee.
- **Status changes never post money.** Assignment, planning, handover, depot counts and issues are operational only.
- **Concurrency.** Row locks are taken on the receiving, the delivery and the load. Postings use idempotency keys. The handover works once: a second handover is ignored and no second record is written.

## 3. Owner decisions (4 December 2026)

1. **Turkey staff** see the customer's payment status, not the amounts. Amounts need `finance:sensitive`.
2. **Shipping only** is the default collection instruction. Authorized staff can override it (FULL, PARTIAL, NONE or SPECIAL, with a reason).
3. **Who bears a transfer fee** is chosen for each payment.
4. **Additional goods costs** carry no commission.
5. **After arrival**, weight-related money corrections use a credit note or an additional charge. The weight itself is locked.
6. **Depot handover is mandatory** before any new load is dispatched.
   - Every load created from this release on is flagged `depot_handover_required`. The driver cannot start until the depot has counted the cartons and handed them over.
   - Drivers can still be pre-assigned before arrival.
   - Loads that existed before the release keep their earlier rule: a handover is needed only once the depot starts counting them.
7. **Depot Supervisor permissions** are new:
   - `depot:verify` completes or reopens a load verification;
   - `depot:resolve` resolves a discrepancy.

   Admin and Owner have both by default. The Admin can grant them to a named depot lead under *Users → permissions*. Lebanon staff count cartons, report and escalate discrepancies, and hand goods over.

## 4. Tests and reconciliation

- **Server:** `src/tests/operations-workflow.integration.test.ts` has 9 scenarios, run with real postings on an isolated database (port 5437):
  - fees borne by the customer or the company, with reversal;
  - deposit fees and their reversal;
  - goods costs: idempotent retries, reversal on their own, reversal with the funding, and the role views;
  - collection instruction: FULL, an office payment after assignment, Delivered blocked, the door goods payment split, and reversal;
  - SPECIAL amount and NONE on account;
  - depot counts, issues, handover and reassignment;
  - driver suggestions and the planned date;
  - weight lock, LAND loads and search by AWB / CMR.
- **Acceptance audit:** phase `08-operations-workflow.mjs` declares every posting by hand before it happens. `reconcile.mjs` then checks the ledger independently. It now also checks:
  - each transfer-fee gap (credited minus received) is accounted for exactly once;
  - each goods cost has exactly two legs: the right customer, as goods, and a merchant of the carton;
  - a reversed goods cost is fully mirrored;
  - no collection is zero or negative;
  - no delivery collected more than its amount due.
- Run the reconciliation with `npx tsx docs/acceptance-audit/runner/reconcile.mjs`, because it imports the TypeScript services.

## 5. Known limits

- Driver suggestions are simple: same area, current load and planned date. They do not use live location or traffic.
- Depot counting is by carton count and bag number. As instructed, no barcode scanning was added.
- A goods cost in a currency other than the delivery's is owed on the account. It is not collected at the door.
