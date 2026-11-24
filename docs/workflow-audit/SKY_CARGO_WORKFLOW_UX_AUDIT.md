# SKY CARGO — Workflow & Operational UX Audit

**Date:** 23/11/2026 · **Code audited:** commit `bed6df1` (the version now live) · **Type:** analysis only — no code, schema or business rule was changed.

Every finding below was traced in the repository. Paths are relative to the repository root; `file:line` points at the evidence. Findings marked **(verified)** were re-checked directly in the code after the first pass.

---

## 0. Summary

SKY CARGO has strong building blocks — a correct ledger, idempotent money actions, status transition rules, role permissions, drawers and modals that already do each job — but **the system is organised by department page, not by the job an employee is finishing**. The record an employee is working on (an order, a receiving, a load, a delivery) is rarely carried from one step to the next, so the employee leaves the page, opens another menu, and searches again.

The five root causes:

1. **No “home” for an order.** The Customer Order page shows merchant orders and money, but not receiving status, weights, shipments, loads or deliveries, and none of its rows link anywhere except the customer (`CustomerOrderDetailPage.tsx:197`).
2. **Context is dropped between pages.** Only two pages read URL parameters (`MerchantsPage`, `ReportDetailPage`). Receivings, deliveries, collections, merchant orders and invoices have **no address of their own** — they exist only as drawers or list rows — so no other page can link straight to them.
3. **No “what next / who next”.** A next-step card exists only for a single shipment (`src/lib/nextStep.ts`). The dashboard shows counts per department, never a work list, and its links open bare lists (`todayService.ts:291-335`, `TodayPanel.tsx:129-160`).
4. **The same step lives on several pages, and they disagree.** Arrival can be processed from two pages with different behaviour; shipments can be created five ways; drivers assigned from three pages.
5. **Some steps can be skipped or broken silently.** A load can be closed before it is checked in (its shipments then never get a delivery or a charge); goods money can stay unconfirmed forever; the multi-customer receiving path fails in three places.

The recommended direction (section 5) is **not one giant page**. It is:
- an **Order Workspace** (the order’s full lifecycle, with the next step and who owns it),
- a **Load Workspace** for the transport side,
- **addressable drawers** (every record gets a link, so any page can open it in place),
- **role work queues** (“My work”) replacing count-only tiles,

all built from the existing drawers, modals and APIs, with **every current page kept** and every permission and approval unchanged.

Before any of that, **eight P0 problems** (section 7) should be fixed, because some can damage live data or money today.

---

## 1. Roles and intentional separation of duties (must be preserved)

| Role | Owns | Cannot (by design) |
|---|---|---|
| **Turkey operations** | Customer & merchant orders, receiving, goods confirmation (who pays), shipments, loads up to “On the way” | Arrival, deliveries, collections, paying merchants or “paid now” cash (`receivings.ts:259` needs `finance:write`) |
| **Lebanon operations** | Arrival / check-in, unloading, ready for delivery, driver planning & assignment, collections, hand over | Load creation/edits, orders, receiving |
| **Finance** | Payments, merchant payments, cash, expenses, counts, statements, reports | Orders, deliveries (no `orders:read` / `deliveries:read`) |
| **Driver** | Own deliveries: start, deliver, fail, delay, collect (cash stays on the driver) | Assigning, dispatch decisions |
| **Owner** | Day-to-day business rights | Reversals, approvals, user management, invoice void (Admin only unless granted) |
| **Admin** | Everything | — |

Controls that any redesign must keep exactly as they are: approval thresholds (`limits.ts:75-100`), four-eyes on cash counts (`cashControlService.ts:187-189`), `handovers:net` + reason for keeping money back, shortage reasons, goods money posted once per receiving, overpayment refused without explicit credit, cash-availability checks, office-scoped cashboxes and expenses, reversals Admin-only with reason and dependency check, invoice void + replace with one live invoice per shipment, `clientMutationId` idempotency and row locks, the audit log.

**Principle used in this audit:** a hand-over between two roles (Turkey → Lebanon, operations → finance, office → driver) is **intentional separation**. The problem is never that a second role exists — it is when the first role cannot see *that* it is now waiting on the second role, or when the *same* role must change pages and search again to do its own next step.

---

## A. Current workflow map (how it works today)

### A1. Turkey side — order to load

| # | Step | Page / control | API → service | Status effect | Role |
|---|---|---|---|---|---|
| 1 | Create customer order | `/customer-orders` → `NewCustomerOrderDrawer`; on save the drawer just closes (`CustomerOrdersPage.tsx:187-190`) **(verified)** | `POST /customer-orders` → `createCustomerOrder` | Order OPEN | Turkey |
| 2 | Add merchant order | `/customer-orders/:id` → “Add Merchant” → `NewMerchantOrderDrawer` | `POST /customer-orders/merchant-orders` | MO PENDING | Turkey |
| 3 | Receive goods | **Leave the order.** `/turkey-receiving` → “Receive Goods” → `ReceiveGoodsDrawer`; pick merchant, then optionally the merchant order from a dropdown filtered by merchant only (`ReceiveGoodsDrawer.tsx:654-667`) | `POST /receivings` → `createReceiving`, then `syncMerchantOrderStatus` | Receiving INCOMPLETE (no weight) or RECEIVED; MO/CO statuses re-synced | Turkey |
| 4 | Confirm weight | `/turkey-receiving` row → `ReceivingDetailDrawer` (or bulk: checkboxes → `BulkConfirmModal`) | `PATCH /receivings/:id/confirm-weight`, `POST /receivings/bulk/confirm-weight` | INCOMPLETE → RECEIVED | Turkey |
| 5 | Confirm goods (who pays the merchant) | Same drawer → `GoodsPaymentModal`, or bulk | `POST /receivings/:id/confirm-goods`, `/bulk/confirm-goods` → `confirmGoodsPayment` | Goods money posted once; `goodsPostedAt` set | Turkey (+ Finance for “paid now”) |
| 6 | Create shipment | Five entry points: receiving row button, row menu, success toast in the receive drawer, line modal in the receiving drawer, `/shipments/new` (with or without a receiving) | `POST /receivings/:id/create-shipment` or `POST /shipments` | Shipment WAITING_FOR_LOAD; receiving SHIPMENT_CREATED | Turkey |
| 7 | Put on a load | `/shipments` multi-select → `AddToLoadModal`, or `/loads/:id` → `AddShipmentsToLoadModal` | `POST /shipments/assign-load` | Shipment LOADING; receiving ASSIGNED_TO_LOAD | Turkey |
| 8 | Load leaves | `/loads/:id` status buttons | `PATCH /loads/:id/status` | PREPARING → LOADING → ON_THE_WAY | Turkey |

### A2. Lebanon side — arrival to delivery

| # | Step | Page / control | API → service | Effect | Role |
|---|---|---|---|---|---|
| 9 | Arrival & check-in | `/lebanon-arrival` (one call) **or** `/loads/:id` “Mark Arrived” (two separate calls, `LoadDetailPage.tsx:278-299`) | `POST /loads/:id/process-arrival` → `processLoadArrival` | Load ARRIVED; every shipment READY_FOR_DELIVERY; a READY delivery per shipment (planned driver copied); **shipping charge posted to the customer** | Lebanon |
| 10 | Unloading → Ready for delivery | Either page (`ArrivalLoads.tsx:65-96`, `LoadDetailPage.tsx:848-878`) | `PATCH /loads/:id/status` | Load UNLOADING → READY_FOR_DELIVERY | Lebanon |
| 11 | Plan driver | Before arrival: `/loads/:id` per shipment; after: `/deliveries` | `bulk-plan-shipment-driver`, `bulk-plan-driver` | Planned only | Lebanon |
| 12 | Assign driver | `/lebanon-arrival`, `/deliveries`, or the shipment’s Next Step card | `bulk-assign-driver`, `/:id/assign-driver` (blocked until load is ready) | Delivery ASSIGNED | Lebanon |
| 13 | Warehouse distribution | `/warehouse-distribution` — **read-only** list by driver + print sheet; no assign action | `GET /deliveries/warehouse-distribution` | — | Lebanon |
| 14 | Out for delivery / Delivered / exceptions | `/deliveries` row menu + `DeliveryExceptionModal`; driver cards | `PATCH /deliveries/:id/status` | Delivered → shipment DELIVERED + driver earning | Lebanon, Driver |
| 15 | Collect payment | `/deliveries` → `RecordCollectionModal` (driver cards too) | `POST /finance/collections` → `recordCollection` | Ledger credit; overpayment → ADVANCE (server) | Lebanon, Driver |
| 16 | Driver cash hand over | `/hand-over` | `POST /handovers` | Driver cash → cashbox; shortage recorded | Lebanon / Finance |

### A3. Money

| Workflow | Where | Notes |
|---|---|---|
| Customer payment | `/customers/:id` “Customer Pays Us” → `RecordPaymentModal` (also `/accounts`) | Must say SHIPPING or GOODS; credit needs explicit `allowCredit` |
| Order deposit | `/customer-orders/:id` deposit form | Posts an ADVANCE credit + cashbox leg |
| Goods money | Receiving drawer (Turkey) | Paid-now needs Finance |
| Pay merchant | `/merchants/:id` “Pay Merchant” | `/merchant-payables` is read-only, no Pay button |
| Invoices | `/customers/:id` invoices tab; order page “Create Invoice” | Snapshot at issue; void + replace |
| Statements | Customer profile “Statement PDF”; account statement | Ledger-based, consistent |
| Reversals | `/accounts` ledger lines, deliveries collections, expenses, cashbox movements | Admin only |
| Counts | `/settlements` (count only, never moves money), `/cashboxes` cash counts (posts adjustment, four-eyes) | Two different “count” concepts |

---

## B. Fragmentation report

Each item: **what** · **where (evidence)** · **why it hurts**.

### B1. Lost context between steps (same employee must search again)

1. **Order → receive goods.** The merchant order row has no “Receive goods” action; `ReceiveGoodsDrawer` has no merchant-order prefill; the employee goes to `/turkey-receiving`, picks the merchant again, then picks the merchant order from a dropdown. · `CustomerOrderDetailPage.tsx:297-381`, `ReceiveGoodsDrawer.tsx:654-667` · Two lookups of a record the employee was already looking at.
2. **New order → its page.** Saving a new order only closes the drawer. · `CustomerOrdersPage.tsx:187-190` **(verified)** · The employee must find the order they just created to add merchants.
3. **Customer profile has no Orders tab** and no “New order” action. · Customer profile tabs: overview, shipments, receivings, deliveries, ledger, invoices, activity · Orders and customers are two separate searches.
4. **Order page links nothing but the customer.** Merchant names, merchant order numbers, receiving numbers and shipments are plain text. · `CustomerOrderDetailPage.tsx:55, 316, 321` · To act on any child record the employee leaves and searches.
5. **Receivings, deliveries, collections, merchant orders and invoices have no URL.** The receiving detail is a drawer opened from local state; deliveries exist only as rows on `/deliveries` (tab kept in `useState`, line 97). · `routerConfig.tsx` · Nothing can deep-link to them: the customer profile links a receiving to bare `/turkey-receiving` (`CustomerProfilePage.tsx:552`) and a delivery to bare `/deliveries` (`:669`).
6. **Load → its deliveries and its arrival.** The load API already returns its deliveries (`shipmentLoadService.ts:429`) but the Load page never shows them; “Open Arrival” goes to `/lebanon-arrival` without the load (`LoadDetailPage.tsx:903`).
7. **Lists ignore links that carry filters.** Dashboard “View All” opens `/customers?balanceFilter=positive` but the page keeps its filter in `useState` and never reads the URL **(verified)**; `/cashboxes` links to `/cashboxes/daily?cashboxId=…` and `/accounts?highlight=…`, both ignored; dashboard alerts (“no driver”, “failed”) open unfiltered `/deliveries`.
8. **Back links always return to the list,** never to where the employee came from (no `navigate(-1)` anywhere). · ShipmentDetail → `/shipments`, CustomerOrderDetail → `/customer-orders`, LoadDetail → `/loads` · Coming from a customer profile, the employee loses their place.
9. **Filters reset on every navigation** (all list filters are `useState`). · Coming back to a list means filtering again.
10. **Global search** covers customers, shipments, loads, drivers and merchants only — not orders, receivings, deliveries or invoices. · `server/src/routes/search.ts` **(verified)**

### B2. The same action in several places, behaving differently

11. **Arrival** — `/lebanon-arrival` processes arrival in one call; `/loads/:id` makes two calls (status, then process-arrival) — if the second fails the load is Arrived but not checked in. · `LoadDetailPage.tsx:278-299`
12. **Create shipment — five entry points.** `/shipments/new` sends no `lineId` and no `loadId` on the receiving path: the multi-customer receiving fails with `LINE_REQUIRED`, and the “Put on a Load” selector is **silently ignored**. · `CreateShipmentPage.tsx:215-224, 491` **(verified)**
13. **Add to load — two modals** (`AddToLoadModal`, `AddShipmentsToLoadModal`) plus the ignored selector above.
14. **Assign driver — three pages** (Arrival, Deliveries, shipment Next Step card); **plan driver — two**; the depot page (Warehouse Distribution) can do neither and does not list Delayed/Rescheduled/Failed parcels sitting in the depot. · `deliveries.ts:86-100` **(verified)**
15. **Receivings shown four ways** (Turkey Receiving, customer profile tab, merchant profile, order sub-rows), each with different columns.
16. **Two “count” concepts** — Settlements (records a difference, nothing ever resolves it) and cash counts (posts an adjustment).

### B3. Next step not shown / steps that can be skipped

17. **Goods money can stay unconfirmed forever.** Shipment creation checks only weight, never goods confirmation; no list, filter, queue or alert shows unconfirmed goods money. · `receivingService.ts:421, 484`
18. **Receiving without an order is the default** (“No link”), and the merchant-order link is not checked against the receiving’s customer/merchant; a cancelled order can still receive goods.
19. **A load can be closed before check-in** — `ARRIVED → CLOSED` is allowed and closing does not check `arrivalProcessedAt`; check-in then refuses a closed load. The shipments never get a delivery or a shipping charge and cannot be recovered from the UI. · `statusTransitions.ts:8`, `loadService.ts:256-274`, `:68` **(verified)**
20. **Shipment says “Ready for delivery” before the load is ready** (set at check-in while the load is still Arrived/Unloading); the Next Step card then offers “Choose a driver”, which the server refuses. · `loadService.ts:116-122`, `nextStep.ts:113-117`
21. **The dashboard shows counts only** — nothing is “mine”, nothing is a list with an action.

### B4. Money: several meanings of “owed”, channels not reconciled

22. **A customer payment does not count toward the delivery.** Paying on the profile posts to the ledger but never touches `delivery.amountCollected`; the release rule compares only the delivery (`customerPolicy.ts:94`) **(verified)**. A PAY_BEFORE_RELEASE customer who paid at the office is still blocked at the door with “Record the payment first” → **risk of collecting twice.**
23. **The collection screen refuses overpayment** (`RecordCollectionModal.tsx:124-127`) **(verified)** — so the server’s overpayment → ADVANCE path cannot be used from the screen. *(This corrects my earlier deployment report, which marked requirement 15 PASS from the server test only.)* The modal shows only the delivery due/paid — not the customer’s balance, credit or goods debt.
24. **Order deposits cannot be reversed.** The reversal screen sends the order id; the server only reverses MANUAL entries that have no reference. · `reversalService.ts:166` **(verified)**, `src/lib/reversal.ts`
25. **“Owed” means different things on one screen.** Profile “Shipping Due” includes cancelled/returned deliveries; “Total Collected” includes reversed collections (`customerService.ts:219, 262-275`); the order “Remaining” counts deposits; the invoice “Remaining” does not and is frozen at issue (`InvoicesPanel.tsx:245, 297-322`); “Still outstanding” adds different currencies together.
26. **Merchant payables never shrink** — a later merchant payment does not update the receiving’s goods payment status, and the list has no paid filter; it has no Pay button either.
27. **Driver shortages never resolve** — no screen or endpoint records the driver repaying a shortage.

### B5. Buttons the server will refuse; access gaps

28. Order “Create Invoice” shows for `orders:write` (Turkey) but the API needs `invoices:write` → 403. **(verified)**
29. Load status buttons have no permission checks and include invalid moves; “Reassign Driver” shows on Delivered/Cancelled; assign/plan gated on `deliveries:write` in the UI but `deliveries:assign` on the server.
30. **Report detail pages are forbidden for Finance** — `/reports/:reportKey` has no permission rule, so the guard falls back to Admin/Owner only. **(verified)**
31. **Drivers can read all deliveries** through `/deliveries/warehouse-distribution` (no driver scoping) and, for a driver account not linked to a driver record, through `GET /deliveries`. **(verified for the first)**

### B6. Confusing statuses

32. “Ready for Delivery” is both a load and a shipment status (the shipment reaches it first) and “Ready” a delivery status; “Loading” is both a load and a shipment status (a shipment shows Loading while its load is Preparing); the driver card’s “On the way” means Out for Delivery while the load status “On the Way” means in transit.
33. Customer/merchant order “SHIPPED” means *a shipment record exists*, not that it left Turkey (`customerOrderService.ts:522-525`).
34. The shipment status has no Failed/Cancelled/Returned, so a cancelled delivery shows its shipment as “Ready for delivery”.
35. `goodsPaymentStatus` is set at receiving (by the drawer) and again at goods confirmation; for “customer pays directly” it stays UNCONFIRMED after confirmation.

### B7. Gaps (no concept at all)

36. **Missing / damaged parcels do not exist** anywhere in the schema or code; the arrival hint says “Count parcels on arrival” but there is no count. *(Adding this needs a schema change — out of scope until approved.)*
37. **No status history** with time and user per order/shipment/delivery — only the audit log (Admin-only to read) and `deliveredAt`/`failedAt`.

---

## C. Scenario walkthroughs

Pages counted are the distinct screens the employee must open; “searches” are times they must find the same record again.

| # | Scenario | Today | Problems | Proposed |
|---|---|---|---|---|
| 1 | One customer, one goods entry | Orders → (find new order) → order page → Turkey Receiving (pick merchant + MO) → receiving drawer (weight, who pays) → Create Shipment page → Shipments (select) → add to load. **≈6 pages, 3 searches** | Order and receiving never linked back; next step only by memory | Order Workspace: “Receive goods” on the merchant row (prefilled) → drawer → workspace shows “Confirm goods” → “Create shipment” → “Add to load” in place. **1 page + drawers, 0 searches** |
| 2 | One customer, several merchants | Same as 1 per merchant; the open-MO dropdown filters by merchant only, not customer | Easy to link the wrong customer’s MO (no server check) | Workspace lists each merchant order with its own receive / confirm actions; server validates the MO belongs to the same customer and merchant |
| 3 | Partial receiving | MO becomes PARTIALLY_RECEIVED; nothing tells anyone what is still missing | Remaining goods invisible; order page has no receiving status/weight | Workspace “Goods” tab: expected vs received per merchant, “still to receive” in the pending list |
| 4 | Several goods confirmed together | Turkey Receiving bulk select (built for #20) | Works; but only from the Receiving page, not from an order | Same `BulkConfirmModal` reused inside the workspace for that order’s entries |
| 5 | Received but no shipment | Visible only as a count on Turkey Receiving | No queue; multi-customer receivings fail on `/shipments/new` | Turkey work queue “Received, no shipment”; fix line-shipment path (P0) |
| 6 | Shipment waiting for a load | Shipments list → select → AddToLoad | The `/shipments/new` load selector silently ignored | Queue “Shipments without a load” with inline Add to load; selector either works or is removed (P0) |
| 7 | Load arrives in Lebanon | Lebanon Arrival (check in) → Load page or Arrival (unload, ready) → Deliveries (assign) | Two arrival paths with different behaviour; Close-before-check-in possible | Load Workspace: one arrival action, then Unload → Ready → Assign in place; Close blocked until checked in (P0) |
| 8 | Driver planned before arrival | Load page per shipment (built for #12) | Planned driver not preselected when assigning; Arrival page doesn’t show it | Assign modal preselects the planned driver; Arrival/Load show it |
| 9 | Delivered with payment | Deliveries → row menu Delivered → Collect modal (or driver card) → later Hand Over page | Collect modal shows no customer balance/credit; “Delivered” allowed with money still owed (by design?) | Delivery drawer (addressable) shows customer money context; Delivered + Collect in one dialog for the driver; hand over linked from the driver |
| 10 | Customer with debt or advance | Profile shows several “owed” figures; office payment does not release the delivery; overpayment at door impossible in UI | **Double-collection risk**; credit never applied | One “What this customer owes” definition everywhere; office SHIPPING payment allocated to the delivery (decision needed) |
| 11 | Cancelled / returned / missing / delayed | Deliveries tab + reason; shipment shows “Ready”; no missing/damaged concept; delayed parcels not on distribution | Exceptions invisible from order/customer; missing goods cannot be recorded | Exceptions queue per role; order timeline shows them; missing/damaged as a future, approved schema change |

---

## D. Proposed workflow map

```
CUSTOMER ORDER WORKSPACE  (/customer-orders/:id)          ← Turkey owns, everyone with orders:read sees
 ├─ Stage tracker: Order → Goods received → Goods confirmed → Shipped → On a load → Arrived → Out → Delivered → Paid
 ├─ "Next step" panel: the action, the role that owns it, and a button only if *you* may do it
 ├─ Goods tab: merchant orders → receivings → lines (weight, who pays, shipment)
 │     actions in place (existing drawers, prefilled): Receive goods · Confirm weight · Confirm who pays · Create shipment
 ├─ Transport tab: shipments → load (status, link) → delivery (status, planned/assigned driver, link)
 │     actions in place when permitted: Add to load
 ├─ Money tab: existing ledger panel, deposits, invoices, statement
 └─ Activity tab: audit + WhatsApp, newest first

LOAD WORKSPACE  (/loads/:id)                              ← Turkey until "On the way", Lebanon after
 ├─ Shipments with planned driver (exists) + their deliveries (new section, data already returned)
 ├─ ONE arrival action (process-arrival, single call) → Unload → Ready for delivery → Assign (in place)
 └─ Close only after check-in

ADDRESSABLE DRAWERS (no new pages; the drawer opens from a link on any page)
 /turkey-receiving?receiving=ID   /deliveries?delivery=ID&loadId=&customerId=&status=
 /hand-over?driverId=ID   /cashboxes/daily?cashboxId=ID   /customers?balance=…

MY WORK (dashboard, per role, built on /dashboard/today counts → lists with actions)
 Turkey:   orders with nothing received · incomplete weights · goods money unconfirmed · received, no shipment · shipments without a load
 Lebanon:  loads to check in · to unload · deliveries without driver · failed/delayed · rescheduled for today · drivers holding cash
 Finance:  merchants to pay · cash counts to approve · driver shortages · count differences · customers over credit limit
 Owner/Admin: all of the above as a read view + approvals + exceptions
```

“Where am I / what’s done / what’s next / can I do it here / who is responsible” is answered by **one pure function per entity** (the pattern already exists for shipments in `src/lib/nextStep.ts`): `orderNextStep(order)`, `loadNextStep(load)`, `deliveryNextStep(delivery)`, each returning `{ stage, done[], next, ownerRole, blockedReason }`. The UI shows a button only when the signed-in user holds the permission; otherwise it shows “Waiting on Lebanon operations”.

---

## E. Screen architecture

| Screen | Keep as | Change |
|---|---|---|
| Customer Order detail | **Becomes the Order Workspace** | Add Goods / Transport / Activity tabs, next-step panel, links on every row, in-place actions reusing existing drawers |
| Customer Orders list | Keep | Open the new order after creating it; next-step column |
| Customer profile | Keep | Add Orders tab + “New order”; fix links to receivings/deliveries (open the drawer) |
| Turkey Receiving | Keep (warehouse view of all goods) | Addressable receiving drawer; filters for “goods money unconfirmed”; link to the order |
| Create Shipment page | Keep | Send line and load; or remove the load selector |
| Shipments list / detail | Keep | Detail links receiving and delivery; Next Step respects load readiness |
| Loads list / detail | **Load detail becomes the Load Workspace** | Show deliveries; single arrival call; role-gated buttons; Close after check-in |
| Lebanon Arrival | Keep (queue of loads to process) | Links open the Load Workspace with context; show planned drivers |
| Warehouse Distribution | Keep (depot view) | Include delayed/failed parcels in the depot; Assign action; driver scoping |
| Deliveries & Collections | Keep (dispatch board) | Read URL filters; addressable delivery drawer with customer money context |
| Hand Over | Keep | Accept `?driverId`; shortage repayment (needs a decision) |
| Merchant Payables | Keep | “Pay” opens the existing Pay Merchant modal; paid filter |
| Dashboard | Keep | “My work” lists per role above the existing counts; alerts link with filters |
| Command palette search | Keep | Add orders, receivings, deliveries, invoices |

No page is removed. Department pages stay as the **queue/board views**; the workspaces become the **record views**; drawers become **linkable**.

---

## F. Priority matrix

### P0 — critical (data, money or broken paths)

| # | Problem | Evidence | Fix (small, server-side guard or UI correction) | Business decision? |
|---|---|---|---|---|
| P0-1 | Closing a load before check-in strands its shipments (no delivery, no charge, no recovery) | `statusTransitions.ts:8`, `loadService.ts:256-274` | Refuse CLOSED unless checked in; hide Close until then | Yes — confirm |
| P0-2 | Office payment doesn’t release the delivery → possible double collection | `customerPolicy.ts:94` | Release rule (or collection screen) considers the customer’s SHIPPING payments; at minimum warn at the door | **Yes — how to allocate** |
| P0-3 | Drivers can read all deliveries (warehouse distribution; unlinked driver accounts) | `deliveries.ts:86-100`, `:17-19` | Scope to own driver; refuse unlinked driver accounts | No (security fix) |
| P0-4 | Multi-customer receiving breaks: drawer weight confirm (no line weights), `/shipments/new` (no line), load assignment skips line shipments | `ReceivingDetailDrawer.tsx:408`, `CreateShipmentPage.tsx:215-224`, `shipmentLoadService.ts:284-287` | Send line weights / line id; update receiving via lines | No |
| P0-5 | “Put on a Load” silently ignored when creating from a receiving | `CreateShipmentPage.tsx:491` | Send it, or remove the field | No |
| P0-6 | Order deposits cannot be reversed | `reversalService.ts:166`, `lib/reversal.ts` | Add a deposit reversal kind that also restores the order figure | Yes — confirm who may reverse |
| P0-7 | Buttons the server refuses (order invoice for Turkey; load status; reassign on finished deliveries; assign vs `deliveries:assign`) | B5 items 28-29 | Gate each button on the same permission/transition as the server | No |
| P0-8 | Finance cannot open report details | `permissions.ts` (`permissionForPath`) | Map `/reports/` to `reports:read` | No |

### P1 — major workflow improvements

1. Order Workspace (tabs, next step, in-place actions, links) — reuses `getCustomerOrderDetail` (extended with lines, shipment number, load, delivery), all existing drawers.
2. Addressable drawers + URL filters on Turkey Receiving, Deliveries, Hand Over, Daily Cashbox, Customers.
3. Context-carrying actions: “Receive goods” from a merchant order (prefilled), open new order after create, customer → orders, links from order rows, Load → deliveries, Arrival → Load.
4. Load Workspace: single arrival path, deliveries section, Close after check-in, planned driver preselected.
5. Role “My work” lists on the dashboard (from existing `/dashboard/today` data).
6. Exceptions visibility: delayed/failed in Warehouse Distribution, exceptions on the order timeline, shipment label reflects delivery exception.
7. Collection modal shows the customer’s balance, credit and goods debt.
8. Goods-money queue (unconfirmed) and Merchant Payables “Pay” + paid filter.
9. One definition of “owed” across profile, order and invoice (invoice deposits/advances rule stays **as is** until you decide).
10. Global search for orders, receivings, deliveries, invoices.
11. Server check that a merchant order belongs to the receiving’s customer and merchant, and that the order is not cancelled.

### P2 — convenience and polish

Back navigation to the origin page; filters remembered per list; status labels harmonised (“In transit” vs “Out for delivery”, order “Shipment created” vs “Left Turkey”); currency symbol instead of hard-coded `$` on the order page; daily cashbox on Beirut business days; “Customer credit” instead of “We owe”; Checked-In tab limited to recent loads; audit and WhatsApp entries link to their record; invoice outstanding computed live; multi-currency totals never added together.

---

## G. Implementation roadmap (safest order)

Each phase is additive, keeps every existing page and permission, ships behind tests, and can be released on its own.

| Phase | Content | Why this order | Risk |
|---|---|---|---|
| **0. Decisions** (you) | The questions in section H | P0-1, P0-2, P0-6 change rules | — |
| **1. P0 safety fixes** | P0-1 … P0-8, each with an integration test | Protects live data and money before any UX work | Low; small server guards and UI gating |
| **2. Linking foundation** | Addressable drawers, URL filters, new-order opens, links on order/profile rows, search coverage | No behaviour change; every later phase depends on links | Very low |
| **3. Order Workspace — read** | Extended order detail API (lines, shipment numbers, loads, deliveries), Goods/Transport/Activity tabs, stage tracker, `orderNextStep` with owner role | Visible value with no new write paths | Low |
| **4. Order Workspace — actions** | Reuse `ReceiveGoodsDrawer` (prefilled), `ReceivingDetailDrawer`, `BulkConfirmModal`, create-shipment-for-line, `AddToLoadModal` inside the workspace; cache refresh of the order after each action | Same APIs and permissions as today | Low–medium |
| **5. Load Workspace + dispatch** | Single arrival path, deliveries on the load, planned driver preselect, distribution assign & exceptions | Lebanon side after Turkey side is proven | Medium |
| **6. Role work queues** | “My work” per role using the next-step functions | Needs phases 3–5 to point at the right place | Low |
| **7. Money consistency** | Collection modal context, goods-money queue, payables Pay, one “owed” definition, shortage repayment (if approved) | Touches money screens last, after you decide the rules | Medium |
| **8. Polish (P2)** | Labels, back navigation, filter memory, currency, time zone | Lowest value per change | Very low |

Each phase is tested the way the requirements 07–20 work was: integration tests on the isolated database, browser checks per role, and a deploy only with your approval.

---

## H. Decisions needed from you

1. **Close a load only after check-in?** (Recommended: yes — P0-1.)
2. **Office payments and delivery release:** should a SHIPPING payment recorded at the office count toward the delivery so the driver doesn’t collect again? If yes: automatically to the oldest deliveries, or chosen by the cashier?
3. **Overpayment at the door:** should the collection screen allow it (it becomes the customer’s advance, as the server already supports), or stay blocked?
4. **Invoice deposits/advances:** still open from requirements 07–20; nothing will change until you decide.
5. **Deposit reversal:** Admin only (like other reversals)?
6. **Goods confirmation before shipment:** must “who pays the merchant” be confirmed before a shipment can be created, or only flagged?
7. **Finance access:** should Finance be able to *read* orders and deliveries (to follow money without asking operations)? Today it cannot.
8. **Missing / damaged parcels:** do you want this concept (parcel count at check-in, missing/damaged record, follow-up)? It needs a schema change, so it would come after the P0 and P1 work.
9. **Driver shortages:** how is repayment recorded today (cash to the office, deduction from earnings)?

---

## I. Correction to an earlier report

In the requirements 07–20 report, requirement **15 (overpayment becomes an advance)** was marked PASS from the server integration test. The server behaviour is correct, but the collection screen refuses any amount above what is left to pay (`RecordCollectionModal.tsx:124-127`), so **an overpayment cannot be entered from the screen today**. It is listed as decision 3 above.
