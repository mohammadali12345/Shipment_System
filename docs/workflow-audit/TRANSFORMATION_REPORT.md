# SKY CARGO — Connected ERP transformation: report

Branch `feature/p0-workflow-fixes` · local only · nothing deployed · no database migrations · all testing on the
disposable test database (127.0.0.1:5437/ship_erp_test).

## 1. What was built (by phase, each a verified commit)

| Commit | Phase | What it gives the employee |
|---|---|---|
| `c884673` | P0 | The 8 safety fixes (load close, office payments at the door, driver scoping, shared receivings, load selector, deposit reversal, server-matching buttons, report access) + overpayment confirmation |
| `d2d842d` | 1 | Searchable keyboard pickers (customers, merchants, drivers, shipments, orders, loads); lists keep filters in the URL; deep links (`/turkey-receiving?receiving=…`, `/deliveries?tab=…&loadId=…`); Back returns to where you came from; Assign Driver search + planned driver preselected |
| `fa0bab3` | 2 | Customer Workspace (profile: Orders tab, New order, "Needs attention", door figures); Order Workspace as the record view (add to load / assign driver in place, Money tab, invoice); work-queue API |
| `b910539` | 3 | Turkey Operations Workspace `/work/turkey` |
| `5717c37` | 4 | Lebanon Operations Workspace `/work/lebanon`; Load Workspace (deliveries worked on the load page) |
| `11fe545` | 5 | Finance & Accounting Workspace `/work/finance`; Hand Over opens a given driver |
| `dfdd1fd` | 6 | "My work" on the dashboard per role (Owner/Admin: all three departments); alerts open the exact queue |
| (last) | 7 | Receive goods from an order opens pre-filled (customer, merchant, merchant order); E2E scenario test; UI consistency |

## 2. Before / after — the 16 scenarios

"Pages" = distinct screens opened; "searches" = times the same record is looked for again. *Before* is from the audit
walk-throughs; *after* was walked through in the browser on the test database (screens named in brackets).

| # | Scenario | Before | After | How |
|---|---|---|---|---|
| 1 | Customer → order → delivered and paid | ≈10 pages, 6 searches | ≈5 pages, 0 searches | Customer → **New order** → Order Workspace (add merchant, **Receive goods** pre-filled, confirm weight, create shipment returns, **Add to load**) → Lebanon workspace (check in → unload → ready) → Load workspace (assign, collect) |
| 2 | Order → Turkey receiving | 4 pages, 2 searches (customer, merchant, then pick the merchant order by hand) | 2 pages, 0 searches | Order Workspace **Receive goods** opens the form with customer, merchant and merchant order filled |
| 3 | Several merchants for one customer | repeat scenario 2 per merchant; merchant-order list mixed all customers | one **Receive goods** per merchant row; merchant-order list grouped "this customer / other customers" | Goods tab |
| 4 | Several customers sharing one receiving | **broken** (weight from drawer, Create Shipment, load status) | works end to end | per-line weights, line shipment, receiving status from all lines; the customer's own line appears in their lists |
| 5 | Partial receiving | invisible | shown on the order ("only part received"), queue "Orders with nothing received" | Order Workspace, Turkey workspace |
| 6 | Individual and bulk goods confirmation | only on Turkey Receiving | Turkey workspace queues **Goods to weigh / Goods money to confirm** with select-all-eligible, bulk confirm, **per-entry results** (refused ones say why) | verified: 2 weights confirmed together, queue 5 → 3 |
| 7 | Shipment creation and load | Create Shipment → Shipments list → select → add to load; **load selector ignored** | load chosen at creation works; **bulk Add to load** from queue "Shipments without a load" (Air/Sea mixing blocked with reason); in place from the order | verified: 2 shipments put on SEA-0675, queue 150 → 148 |
| 8 | Dispatch → Lebanon arrival | Loads → load → status; Arrival page → check in; two-call arrival could leave a load half-arrived | one-call check-in **in the queue row** | Lebanon workspace "Loads to check in" |
| 9 | Unloading and distribution | load page or arrival page, then the deliveries board | **Start unloading / Mark ready** in the queue row; deliveries on the load page | verified on SEA-0688 |
| 10 | Driver assignment and delivery | deliveries board (no load filter), planned driver not preselected | load page "Deliveries on this load" or queue "Deliveries without a driver": select several → Assign, planned driver preselected; not-ready deliveries cannot be selected and say why | verified |
| 11 | Office payment, then collection at the door | the door asked for the full amount → **double collection risk**; pay-before-release blocked | door shows "paid at office", left to collect reduced, release allowed; extra at the door becomes an advance | verified: $100 due, $40 office, $60 door |
| 12 | Customer advances and deposit reversal | deposits could not be reversed | Admin/Owner reverse from the order (Money tab) with a reason; audited | verified in UI and API |
| 13 | Merchant payments and balances | Merchant Payables (no Pay) → Payment History → find merchant → pay: 3 pages, 1 search | Finance workspace **Merchants we owe → Pay merchant** in place: 1 page, 0 searches | verified: queue 146 → 145 |
| 14 | Driver hand over and settlement | Hand Over page, find the driver | "Drivers holding cash" (Finance) → **Hand over** opens that driver's form | E2E test: cash held → 0 |
| 15 | Failed / cancelled / returned | deliveries board tabs only | Lebanon **Exceptions** queue, attention strips on customer and order, re-plan link | E2E test |
| 16 | Several roles on one workflow | each role navigates the full menu | each role's dashboard shows only its queues; workspaces show the owner role of the next step ("Waiting on Lebanon operations") | E2E + queue tests |

## 3. Shared building blocks (used everywhere, not re-implemented per page)

- `RemotePicker` — combobox: server search, ↑/↓/Home/End/Enter/Esc, clear, groups, disabled options with reason.
- Picker hooks: customers (name/code/phone), merchants, drivers, shipments, orders, open loads, accounts.
- `useUrlState` / `useUrlParam` — filters, tab, page and open record in the URL (batched, Back-safe).
- `useGoBack` — returns to the previous page with its filters; falls back to the list on direct links.
- Work queues — each defined once on the server; the same definition gives the count and the list (`?queue=`),
  filtered by the caller's read permissions. Tests prove count = list for every queue.
- `QueueRail`, `DeliveryWorkTable` (select, bulk assign, collect), `MyWorkPanel`.
- Pure "next step" functions with unit tests: `orderProgress`, `customerAttention`.
- Office payments are given to the oldest open delivery first; deliveries made in the same check-in are ordered by
  their delivery number (deterministic).

## 4. Safety: what did not change

- No business rule, approval, permission or accounting calculation was changed except the three approved P0 decisions.
  Every workspace action calls the existing endpoint; the server still decides.
- Workspaces never widen access: Lebanon staff still cannot open orders; Finance cannot reverse deposits; Turkey cannot
  check in, assign drivers or record payments (all asserted in tests).
- Classic pages are all still there; the Order Workspace links to the classic order page.

## 5. Tests

- Server: full suite 61 files, 570 tests pass; the only failures are the two known baseline ones (also failing on
  the old code): `phase-x1` simultaneous bag-number race (raw P2002) and `phase-k` K18 settlement (400).
- New: `p0-workflow-fixes` (14), `work-queues` (5), `transformation-e2e` (10), client `orderNextStep` (5),
  `customerAttention` (6).
- Browser (test database): every workspace in owner/turkey/finance roles, desktop + phone width, light + dark.

## 6. What remains (not done in this round)

1. Global search now finds customer orders (opens the workspace) and goods entries (opens the drawer); deliveries and
   invoices are not in it yet.
2. A delivery has no drawer of its own; links open the deliveries board searched to that shipment (`?q=`).
3. Some short lists still use plain selects (currency, area, goods type, cashbox) — acceptable today; the long ones
   (customers, merchants, loads, merchant lines) were migrated.
4. Activity on the Order Workspace is built from record dates; the full audit trail stays Admin-only.
5. Finance "drivers holding cash" count reads each driver's balance (fine for dozens of drivers; would need a
   grouped query for hundreds).
6. The deliveries board's own driver filter is still a plain list of all drivers.

## 7. Decisions needed from the owner

1. **Office payments and the order's money summary.** The door correctly counts shipping paid at the office, but the
   order's ledger summary does not (the payment is on the customer account, not on an order), so an order can show
   "40.00 remaining" while nothing is left at the door. The workspace explains it. Should office shipping payments be
   allocated to orders in that summary (a change to a financial calculation)?
2. **Linking another customer's merchant order** when receiving goods is now separated and labelled, but still
   allowed. Should the server refuse it?
3. Goods money confirmation required before a shipment? (today a reminder only)
4. May Finance read orders and deliveries? (affects the Finance workspace content)
5. Missing / damaged parcels — needs a schema change.
6. How a driver repays a shortage.
7. The invoice deposits/advances rule (still open, unchanged).
8. A "Customer Service" role does not exist; create one (customers, orders, status, permitted payments)?
