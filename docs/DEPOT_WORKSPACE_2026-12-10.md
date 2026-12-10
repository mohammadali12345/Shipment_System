# Depot workspace — 10 December 2026

Depot staff are the **Lebanon operations** role. The Depot Supervisor is anyone with `depot:verify` / `depot:resolve` (Owner and Admin by default; the Admin can grant both to a depot lead).

| Point | Already there | Added |
|---|---|---|
| 1. Incoming loads | Loads on the way with date and reference; shipments and customers inside | Air / Sea / Land filter, search, **Late** mark after the expected date |
| 2. Receiving and verification | Arrival check-in, counting, four kinds of discrepancy | **Mark arrived** on the Depot page; Expected / Received / Missing-remaining / Damaged / Extra; a load is verified only when **every** discrepancy is resolved (before, escalated ones were let through) |
| 3. Customer information | Name, code, links | **Customers** tab: phone, address, cartons, goods, shipments; search by name, code, phone, shipment or bag number |
| 4. Drivers | Assigning and planning on other pages | All active drivers on the Depot page with customers, addresses and carton numbers; plan or assign from the load; suggestions also before arrival |
| 5. Preparing deliveries | Grouping by driver, one handover only | **Batches** (DB-0001 …), the exact carton numbers of each handover, the reason when goods are not ready |
| 6. Monitoring | Status changes, failed, rescheduled | **Deliveries** tab by status, including Late; **Returns** with condition (good, damaged, incomplete) |
| 7. Money | No waiving or lowering without `customers:override` | Amount to collect and its rule (required, partial, waived for now) |
| 8. Tasks | Work queues, escalation, audit log | **Today** tab, bell alerts, loads given to a worker, names of who counted, reported, resolved, verified and handed over |

## Privacy gap closed

The load, shipment and customer answers sent goods values, load costs and load profit to Lebanon staff. The server now removes them for anyone without `finance:sensitive` or `receiving:read`. The customer statement PDF now needs `finance:sensitive`, and today's company income is no longer sent to depot staff.

## Rules worth knowing

- Damaged or incomplete returns open a discrepancy. The goods cannot leave again until the supervisor resolves it.
- If the office puts a failed delivery back to Ready after a handover, the depot must still record the condition before the next handover.
- A recount does not close a discrepancy. The supervisor does, so a missing carton cannot disappear quietly.
- Carton numbers are the customer's own running numbers when the shipment is their whole receiving, otherwise 1 to n inside the shipment.
- Nothing on the Depot page posts money, except **Mark arrived**, which adds the shipping charges exactly as Lebanon Arrival does.

## Database change

One additive migration, `20261210100000_depot_batches`: tables `depot_batches` and `depot_batch_lines`, and a nullable `depot_assignee_id` on `loads`. No existing row changes.

## Checks

- `depot-workspace.integration.test.ts` (8 tests) and `cartons.test.ts`.
- `docs/acceptance-audit/runner/capture-depot-2026-12-10.mjs` works the whole flow in a browser as depot staff and as supervisor. Screens: `docs/acceptance-audit/evidence/screens/depot-2026-12-10/`.

## Second pass: drivers, names and samples

- **Name and code everywhere.** `CustomerText` / `customerLabel` show "Name (CODE)" on load cards, Today, batches, driver cards, discrepancies, deliveries, returns, search and reports.
- **Giving goods to a driver** (Drivers & handover): tick customers under *Waiting for a driver*, *Give to driver*, and they stay selected on that driver's card for the handover. *Give all planned* assigns every planned customer. One box ticks the whole handover.
- **Driver's list**: WhatsApp, copy, or printed sheet. The sheet holds open jobs and today's deliveries, wraps long names and addresses, and reads Arabic in the right order.
- **Progress by phone**: *Driver left*, *Delivered*, *Not delivered*. Delivered does not record money; Collect does.
- **Driver's app**: says when goods still wait at the depot, shows the carton numbers, and refreshes every 20 seconds.
- **Fixed**: a delivery moved to another driver leaves the old batch; a recount after an incomplete return counts; delivery search finds driver names.
- **Samples**: `server/src/scripts/depot-samples.ts` adds three of every case. It refuses any database that is not local and named `*_test`.
