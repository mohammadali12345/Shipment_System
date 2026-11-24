# SKY CARGO — Connected ERP transformation: architecture & dependency plan

Branch: `feature/p0-workflow-fixes` · Local only · No deployment · No schema migrations planned.

## 1. Principles (apply to every phase)

1. **The server stays the single source of rules.** Workspaces only *read* through new read-only endpoints and *act*
   through the existing endpoints (same permissions, approvals, audit). No business rule is copied into the UI; the
   "next step" functions only describe where records are.
2. **A workspace is not a permission.** Every workspace endpoint filters by the caller's permissions and says what is
   hidden (`hidden: {...}`), as the Order Workspace already does.
3. **Record views, queue views, drawers.** Department pages stay as queue/board views; workspaces are record views;
   drawers become addressable (`?receiving=ID`, `?shipment=ID`, …) so any queue or summary can open the exact record.
4. **Context travels.** The selected customer / order / load is carried in the URL and in navigation state; "Back"
   returns to where the person came from with filters intact.
5. **Classic pages are never removed.**

## 2. Building blocks (shared, built once)

| Block | What | Reuses |
|---|---|---|
| `RemotePicker` (upgraded) | Searchable combobox: type-to-search on the server, ↑/↓/Home/End/Enter/Esc, clear, groups, disabled options with reason, errors | existing RemotePicker (all current callers keep working) |
| Picker hooks | `useCustomerPicker`, `useDriverPicker`, `useShipmentPicker`, `useOrderPicker` (+ existing merchant/load/account) | existing list endpoints with `?search=` (server caps page at 100 — pickers never load "all") |
| `useUrlState` | Filters, search, tab, page and selected record in the URL (survive Back, shareable deep links) | react-router `useSearchParams` |
| Addressable drawers | `?receiving=ID` etc. opens the existing drawer on any page | ReceivingDetailDrawer, … |
| `BulkResults` | Per-record success/failure after a bulk action, with reasons | pattern from BulkConfirmModal |
| `WorkspaceShell` | Header (record identity) · stage tracker · next-step panel · attention strip · tabs · context side panel | Order Workspace preview |
| Work queues API | `GET /api/work/queues?area=turkey|lebanon|finance|management` → per-queue counts + first rows, permission-filtered | today/alerts service queries |

## 3. Phases and dependencies

```
P0 stabilization ─┐
                  ├─ Phase 1  shared selectors · useUrlState · addressable drawers · bulk results
                  │     └─ Phase 2  Customer Workspace + Order Workspace (complete)
                  │           └─ Phase 3  Turkey Operations Workspace (queues → order/receiving in place)
                  │           └─ Phase 4  Load Workspace + Lebanon Operations Workspace
                  │                 └─ Phase 5  Finance Workspace (reuses money modals, reversal, handover)
                  │                       └─ Phase 6  Management command center + role task queues
                  └──────────────────────────── Phase 7  consistency, performance, responsive, E2E scenarios
```

Order adjusted from the brief: the **work-queues API** is built in Phase 3 (first consumer) and extended in 4–6,
because the management dashboard (6) only aggregates queues that 3–5 define.

## 4. Per-phase scope

**Phase 1** — Upgrade RemotePicker; replace the lists that are capped at 100 or not searchable (new order: customer;
new merchant order: merchant; Create Shipment: customer, load; Receive Goods: customer, merchant, per-line merchant;
driver filters); `useUrlState` on the main lists (Customers incl. the dashboard `?balance=` link, Shipments, Loads,
Turkey Receiving, Deliveries incl. tab, Customer Orders); `?receiving=ID` deep link; return-to-origin "Back".

**Phase 2** — Customer Workspace `/customers/:id/workspace`: profile summary, money position (permission-gated),
orders (with "New order" carrying the customer), goods/receivings, shipments & deliveries, invoices/statement links,
activity, pending actions. Order Workspace: Money tab with order charges/payments, invoice action (invoices:write),
Activity from the audit log for audit:read holders, actions in place (add to load, assign driver via existing modals).

**Phase 3** — Turkey Workspace `/work/turkey`: queues (orders with nothing received, goods to weigh, goods money
unconfirmed, received without shipment, shipments without a load, loads being prepared); selecting a row opens the
record in a side panel with the existing actions (receive, confirm weight / bulk confirm, create shipment, add to load,
dispatch load).

**Phase 4** — Load Workspace (load page: stages, deliveries section, one arrival action, unload → ready → assign in
place) and Lebanon Workspace `/work/lebanon`: incoming loads, to check in, to unload, depot (incl. delayed/failed),
without driver, out for delivery, exceptions, drivers holding cash → hand over.

**Phase 5** — Finance Workspace `/work/finance`: customer balances & advances, office payments, merchant payables
(pay in place), cashboxes & counts to approve, driver cash & handovers, reversals, invoices, data checks. Separation
of duties unchanged (reverse/approve stay Admin-held rights; deposits Admin/Owner).

**Phase 6** — Dashboard "My work" per role from the queues API; management command center with Turkey/Lebanon/
money/exception summaries that open the exact filtered queue or record.

**Phase 7** — Visual/UX consistency pass, list performance (pagination, memoization), light/dark, tablet/phone,
16 end-to-end scenarios with before/after counts, final report.

## 5. Decisions that may need the owner (raised when reached, not assumed)

- Whether Finance may read orders/deliveries (decision 7 of the audit) — affects Finance Workspace content.
- Whether goods confirmation becomes required before shipment (decision 6) — today it is a reminder only.
- Missing/damaged parcels (decision 8) needs a schema change — not built.
- A "Customer Service" role does not exist today; its experience is approximated with existing roles until approved.
