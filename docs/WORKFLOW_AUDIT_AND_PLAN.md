> **Status, 27 Nov 2026:** waves A–F are done. Wave D (financial) was built with the decisions approved on
> 27 Nov 2026. See ACCEPTANCE_AUDIT_REPORT.md, Update 7. Scanning is left as it is, per your instruction.

# SKY CARGO — end-to-end workflow audit and implementation plan (26 Nov 2026)

Scope: every module, role, page and workflow, with financial dependencies. The audit was read-only; file:line
references are kept in the working notes. Principle: **connect and improve what works; do not rebuild it.**

## 1. Where the system stands

**Solid foundations (keep):**
- One ledger with audited reversals.
- The customer-credit allocation shared by the door, orders, invoices and statements.
- The acceptance audit: 355 checks and an independent reconciliation to the cent.
- Role permissions enforced on the server.
- Lazy-loaded routes, a Ctrl/Cmd+K command palette, and work queues defined once on the server, so the count always
  matches its list.
- The order workspace: the best-connected page, with stage tracker, next step, in-place drawers and timeline.
- Driver shell: large buttons, call and directions, collection in place.

**The core problem: work is organised by module, not by job.** Staff jump between pages to finish one task, and many
records are shown without a link to their related records.

## 2. Findings

### 2.1 Customer (the 360 gap)

| Task | From the customer page today |
|---|---|
| Edit, archive, payment, invoice, statement PDF | ✔ in place |
| New order | Drawer, then it **leaves** for the order workspace |
| New receiving / new shipment | **Leaves** for /turkey-receiving and /shipments/new |
| Receivings | Links **leave** for /turkey-receiving. The drawer exists but is not used here. |
| Shared cartons | Cartons owned by another customer are **missing** from the customer's goods list |
| Loads | Plain text, no link |
| Credit notes | **Not visible**. Only on each shipment page. |
| Goods returns / refunds | **Not visible**. Only inside the receiving drawer. |
| Customer credit (unused) | **Not shown** (only the credit limit) |
| Order deposits, reversals | Not from the customer page |
| Timeline | Only edits to the customer record itself (last 10). **No cross-record history.** |

### 2.2 Departments
- **Turkey:**
  - Queues work, with in-place drawers and bulk weight, who-pays and add-to-load.
  - "Receive goods" and "Create shipment" leave the workspace.
  - In the receiving drawer, customer and merchant are plain text.
  - Refund approvals waiting are in no queue.
- **Lebanon:**
  - Load steps are one click.
  - Delivery assign and collect happen in place.
  - **Exceptions only link out** ("Re-plan" goes to /deliveries); reschedule, return and cancel exist only on the board.
  - The deliveries board shows customer as plain text and has no load column, with a page size of 8.
- **Finance — broken for the FINANCE role:**
  - "Delivered, money owed" is counted with collections:read, but its list needs deliveries:read, so it is refused
    and shows "All done here".
  - Driver links show Forbidden.
  - Cash counts can never be decided (finance:approve is Admin-only).
  - Reversals and count rows have no link to their record.
  - No refund-claims queue.
- **Driver:**
  - Good card flow.
  - Status changes and collections **fail offline** (only customer and receiving creation are queued).
  - No search or proof of delivery.
  - "Could not deliver" appears only after starting the job.
- **Admin:** settings, users and access are complete. No queues (pending approvals, locked users).
- **Everyone** lands on the Dashboard rather than their own workspace.

### 2.3 Search and barcodes
- **No barcode support:**
  - no scan box;
  - the camera is blocked by the security header;
  - the bag number is searchable only in Ctrl+K (receivings, Turkey roles).
- Receivings, shipments and deliveries lists do not search bag numbers.
- Invoices, deliveries and payments are not in global search.

### 2.4 Data, states and performance
- **Panels that fetch by hand:** CreditNotesPanel and GoodsReturnsPanel invalidate nothing after a change, so
  balances elsewhere stay stale until a reload.
- About 17 pages use ad-hoc query keys.
- **Error handling:** 26 of 85 pages handle errors. There is no shared error state and no error boundary, and detail
  pages show "not found" for any error.
- **Page sizes:** 8 (shipments, receivings, deliveries, expenses, accounts) is too small for large volumes. There is no
  virtualization (not needed at 25–100 rows).
- **Client permissions:** the client's copy of FINANCE permissions is missing invoices:read and collections:read,
  which the server grants.

### 2.5 Tablet and design
- Between 768 and 1024 px there is no persistent navigation (hamburger only). Tables have 1000–1100 px minimum widths
  and no column priority.
- The sidebar collapse is not remembered.
- Recent panels hand-roll their inputs instead of using the shared FormField styles. Font sizes are hard-coded.

### 2.6 Financial (from the acceptance audit)
- Production blockers: day close, stale counts and shortage accounting, driver shortage repayment, Finance refund
  workspace. See docs/acceptance-audit/PRODUCTION_BLOCKERS_PLAN.md.
- New finding: **the profit report never subtracts commission refunds and does not see write-offs or shortages**
  (decision X1).

## 3. Decisions needed from you (nothing below is implemented until approved)

| # | Decision | Why it is yours |
|---|---|---|
| X1–X3, C1–C6, K1–K5, S1–S6, M1–M2 | Accounting rules for the four blockers and profit reporting | Accounting policy (PRODUCTION_BLOCKERS_PLAN.md) |
| P1 | Finance role: allow reading the delivery list (for "Delivered, money owed") and driver pages? Allow approving cash counts? | Changes who sees what (H-8) |
| P2 | Should each role open in its own workspace (Turkey → /work/turkey, …) instead of the Dashboard? | Daily habit of every user |
| P3 | Camera scanning on tablets/phones: unblock the camera for this site? A keyboard/USB scanner works without it. | Security header |
| P4 | Driver offline: queue status changes and collections offline and send them later? Cash collected offline is recorded late. | Cash control |
| P5 | Proof of delivery (photo or signature) for drivers? | Process, storage |

## 4. Implementation plan (local checkpoints, one commit per wave)

**Wave A — Customer 360** (no business rule; uses existing services):
1. **Server:**
   - The customer page includes shared-carton receivings where the customer owns a line.
   - New read-only routes: `GET /customers/:id/credit` (credit in force, applied, unused, from the allocation),
     `GET /customers/:id/credit-notes`, and `GET /customers/:id/timeline`. The timeline is chronological across
     orders, receivings, shipments, loads, deliveries, money entries, invoices, credit notes and goods returns. It is
     permission-filtered: money only with finance-sensitive.
2. **Customer page:**
   - New tabs: **Returns & credits** (credit notes, goods returns with their panel actions) and **Timeline**.
   - Receivings open the drawer in place.
   - "New receiving" opens the receive drawer in place.
   - Load links.
   - Unused credit on the money overview.
   - Order deposits reachable from the orders tab.
3. **Panels:** CreditNotesPanel and GoodsReturnsPanel move to TanStack Query, invalidate the customer, order,
   delivery, account and cashbox caches after every change, and get loading and error states.

**Wave B — connect the records:**
- Links instead of plain text:
  - customer and merchant in the receiving drawer;
  - customer and load on the deliveries board;
  - delivery and driver on shipment detail;
  - customer and merchant on load detail;
  - customer on the driver profile;
  - shipments on invoices;
  - original records on reversal and count rows.
- Every link is permission-aware: text when the user may not open it.

**Wave C — department queues and speed:**
- Finance: **"Merchant refunds to collect"** queue and panel (refinement 2 is approved; no M1/M2 needed).
- Turkey (Admin/Owner): **"Refunds to approve"** queue.
- Lebanon exceptions: reschedule, return and cancel in place (the same actions and rules as the board).
- Bag-number search on receivings, shipments and deliveries, and a **scan box** (keyboard/USB scanner: type or scan
  and press Enter). It opens the matching receiving, shipment or delivery wherever the user is allowed. Deliveries are
  added to global search.
- Larger default page sizes (25) with a size selector.
- Workspace tables show real errors instead of "All done here".
- Client permission list synced with the server (bug fix; the server stays the authority).

**Wave D — financial completeness** (after your decisions): day close, counts, driver shortages, profit report, as in
PRODUCTION_BLOCKERS_PLAN.md.

**Wave E — UX polish:**
- tablet navigation (persistent icon rail 768–1024 px) and remembered collapse;
- column priority on wide tables;
- a shared error state and error boundary;
- form controls unified.

**Wave F — validation after every wave:**
- the server and client suites;
- the full acceptance audit replayed from an empty database with independent reconciliation;
- browser checks at desktop (1366) and tablet (1024/768) widths for each role;
- new end-to-end journeys (registration → receiving → shipment → load → delivery → payment → invoice → return)
  added to the audit runner.

## 5. Progress (26 Nov 2026, local commits only)

| Wave | Status | Commit |
|---|---|---|
| A — Customer 360 | **Done.** Timeline, Returns & credits, shared cartons, in-place receiving and new receiving, load links, unused credit, panels refresh all caches. | 6ced706 |
| B — connect the records | **Done** for the receiving drawer, deliveries board, shipment detail, load detail and driver profile. Remaining: invoice shipment links, links on reversal and count rows. | 8281688 |
| C — queues and speed | **Partly done.** Done: scan box and scan lookup, bag-number search, deliveries in global search, Finance refund queues (collect / approve), real queue errors, client permission sync, page size 25. **Remaining:** Lebanon exceptions handled in place. | 8281688 |
| D — financial completeness | **Waiting for your decisions** (PRODUCTION_BLOCKERS_PLAN.md, X1–M2). | — |
| E — UX polish | Not started: tablet nav rail, remembered collapse, column priority, error boundary, unified form controls. | — |
| F — validation | Run after each wave. Latest: server 635/635, client 14/14, build OK, audit 355 pass / 0 fail, all 19 accounts reconcile exactly, browser checks at 1366 / 1024 / 768 with no page errors. | — |
