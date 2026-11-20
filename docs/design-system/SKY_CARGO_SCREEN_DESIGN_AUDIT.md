# SKY CARGO — Screen Design Audit

Screen-by-screen documentation of the **rendered** design (commit `9c51424`). Evidence: page sources under `src/pages/`, the shared component matrix below, and screenshots in `screenshots/` (captured 11/11/2026 from the same design code with test data; names such as "PHASE-…" are test records, not design). Screens added after 11/11 (Customer Orders, Customer Order detail, WhatsApp History) are audited from source only — no screenshot exists (the local stack was reconfigured and was not changed for this audit).

Every office screen sits inside the same frame (Design System §6): floating sidebar · sticky command bar (module icon, breadcrumb, title, subtitle, utilities) · module tabs when the module has several pages · page content in `.page-container` · phone bottom bar.

## Component usage matrix (counts of JSX usages per page source)

| Page | Overview band | Workflow strip | KPI tiles | Tables | Status tabs | Drawers | Modals | Empty states | Charts |
|---|---|---|---|---|---|---|---|---|---|
| Dashboard | — | — | 4 custom KPI cards | — (load cards) | segmented ×4 | 2 | — | 4 | 7 |
| Receiving (Turkey warehouse) | 1 | 1 | 5 | 2 | — | 2 | — | 1 | — |
| Shipments | 1 | 1 | 4 | 2 | — | — | — | 2 | — |
| Loads | 1 | — | 4 | 1 | 1 (+segmented) | 1 | — | 1 | — |
| Lebanon Arrival | — | 1 | 4 | 2 | (inner tabs) | — | — | 1 | — |
| Warehouse Distribution | — | 1 | 4 | — (driver groups) | — | — | — | 1 | — |
| Deliveries & Collections | 1 | 1 | 4 | 1 | 1 | — | 2 | 2 | — |
| Drivers | — | — | 4 (2 rings) | 2 | — | 2 | 3 | 1 | — |
| Customers | — | — | 4 (2 rings) | 2 | — | 1 | — | — | — |
| Customer profile | — | — | 2 + money tiles | 5 | inner tabs | 1 | 3 | 4 | — |
| Customer Orders (list / detail) | — | — | — | 1 / 1 | — | 1 / — | — | inline | — |
| Merchants / Merchant profile | — / — | — | 4 / — | 1 / — | — | 2 / 1 | 3 / 3 | — / 1 | — |
| Money (financial overview) | — | — | 4 summary cards | — | — | — | — | 1 | 5 |
| Payment history (accounts) | — | — | — | 1 | 1 | — | modals | 1 | — |
| Cashboxes / Daily cashbox | — | — | 1 / 4 | 3 / 1 | — | — | 3 / — | 2 / 2 | — / 6 |
| Expenses | 1 | — | 3 + headline | 2 | — | 2 | — | 1 | 7 |
| Driver cash hand-over | — | — | 4 | 2 | — | — | 2 | 2 | — |
| Balance checks / Customer balances / Payables | — | — | 3 / 3 / 1 | 2 / 1 / 1 | — | — | — | 1 | — |
| Data integrity | money-health band | — | — | — | — | — | — | — | ring |
| Reports overview / report detail | — | — | category tiles / 32 | — / 1 | 1 | — | — | — / 1 | 3 / 60 |
| Settings | — | — | — | 1 | 1 | — | — | 1 | — |
| Employees / Audit / Import / WhatsApp history | — | — | 3 / — / — / — | 1 / 2 / 1 / 2 | — | 1 / — / — / — | — | 1 each | — |
| Sign-in / Staging gate | split hero | — | — | — | — | — | — | — | corridor |

---

## 1. Sign-in and staging access

**Sign-in** (`src/pages/Login/LoginPage.tsx`) — screenshots `login-desktop-light.png`, `login-desktop-dark.png`, `login-mobile-dark.png`.
- Layout: two columns from `lg`. Left: hero panel (`ct-hero`, `m-3`, radius 28px, `w-[min(560px,46%)]`) — mark (48px) + "SKY CARGO / SERVICES · CONTROL TOWER", headline "Turkey to Lebanon, in one view." (2.4rem/800, −0.035em), one-line pitch, decorative corridor in a glass panel (labels "AIR LANE / SEA LANE", no numbers), three feature rows with white-on-glass icon tiles. Right: centred form card (max 420px).
- Hierarchy: brand panel draws the eye; the form card is plain white with a 3px gradient top edge, display title "Welcome back", 13.5px helper.
- Components: `FormField`, icon-prefixed inputs (`pl-9`), password reveal toggle, large primary `Button` with sheen and loading state, security note with shield icon, `ThemeSwitcher` top-right.
- Interactions: failed sign-in shakes the card (`.feedback-shake`) and shows an error toast; theme switch.
- Responsive: below `lg` the hero panel is hidden; a compact brand row (44px mark) sits above the card.
- Strengths: strongest first impression; reuses the dashboard hero language exactly.

**Staging access gate** (`src/components/ui/StagingGate.tsx`) — off-system styling: slate background, white card with amber border, amber "STAGING — test data only" pill, plain input and slate-900 button; not themed. **Staging banner** (`StagingBanner.tsx`): 6px amber line across the top + amber pill bottom-left on every page (visible in staging screenshots).

## 2. Dashboard ("Control Tower") — `src/pages/Dashboard/DashboardPage.tsx`
Screenshots: `dashboard-desktop-light.png`, `dashboard-desktop-dark.png`, `dashboard-tablet-light.png`, `dashboard-mobile-light.png`, `dashboard-mobile-dark.png`.
- Layout (top → bottom, staggered rise): **hero** (greeting, live badge, headline sentence built from real counts, quick-action dock, live corridor, 7 journey "stations") → **4 KPI cards** (rings/mini-trends) → **analytics grid** 12 cols at xl (money-flow area chart 8 + stage donut 4; flow bar chart 8 + cash-position panel 4) → **finance strip** (4 tiles, 3rd a dark feature card) → **work queues** by office (sections with attention tiles) → **load board** (cards 1/2/3/4 cols) → **balances** list with progress bars + **feed** panel with a Payments/Activity segmented switch.
- Hierarchy: hero (dark, largest type) › KPI numbers (2.1rem) › panel titles (15.5px display) › body.
- Components: `ControlTowerHero`, `RouteCorridor`, `KpiCard`, `RingGauge`, `MiniTrend`, `MoneyFlowChart`, `ShipmentFlowChart`, `DonutChart`, `Panel`, `Segmented` (range 7D/30D/90D, currency, feed), `StatusBadge`, `ActionMenu`, `RightDrawer` (record detail), `EmptyState`.
- Interactions: stations and KPI cards navigate; donut/area tooltips; segmented range reloads data; load card opens a drawer, its "…" menu changes status; counters count up; pointer spotlight on cards.
- Responsive: hero corridor hidden < `sm`; stations 2 → 4 → 7 cols; dock becomes a swipe row on phones; analytics panels stack < xl.
- Empty data: each panel shows an empty state ("No money recorded yet", "No active loads", …) instead of fake charts.
- Strengths: richest and most distinctive screen; best reference for dashboards in any industry (hero + KPI + analytics grid + operational lists).

## 3. Receiving (Turkey warehouse) — `src/pages/TurkeyReceiving/TurkeyReceivingPage.tsx`
Screenshot: `receivings-desktop-light.png`.
- Layout: actions row (import, export, print, primary "Receive Goods") → **workflow strip** (Receive → Create shipment → Put on a load; this page is step 1) with real "incomplete" and "waiting" counts → **overview band** "Turkey warehouse" (receivings by state, click to filter; side figures "still in the warehouse" / "shipped or on a load") → 5 KPI tiles (received today, incomplete, waiting, parcels, weight) → table shell with search + status/merchant/goods filters → paginated table.
- Drawers: `ReceiveGoodsDrawer` (large multi-section form), `ReceivingDetailDrawer`.
- Strengths: clear "where am I in the process" framing; filter-by-chip interaction.

## 4. Shipments — `src/pages/Shipments/ShipmentsPage.tsx`
Screenshots: `shipments-desktop-light.png`, `shipments-desktop-dark.png`, `shipments-mobile-light.png`.
- Layout: **overview band** "Shipment journey" (every status as a coloured segment + chips with counts and %, click to filter; side figures open by air / open by sea / delivered) → 4 KPI tiles → **workflow strip** (current step "Create shipment") with an explanatory note → export + primary "New Shipment" → table shell (search; method/status/load filters on a second row) → table with checkbox selection, bulk action bar, row "…" menu → pagination.
- Detail: `ShipmentDetailPage` (screenshot `shipments-detail-desktop-light.png`): back link + actions; header card (code chip, status and mode badges, 4-column key facts); "next step" card with coloured left edge and status eyebrow; **journey stepper** (7 numbered/checked steps); two-column links/contact cards.
- Strength: the canonical list-workspace composition (band → KPIs → flow → toolbar → table).

## 5. Loads (consolidations) — `src/pages/Loads/LoadsPage.tsx`, `LoadDetail/LoadDetailPage.tsx`
Screenshots: `loads-desktop-dark.png`, `loads-tablet-dark.png`, `loads-detail-desktop-light.png`.
- List: overview band "Load pipeline" (click to filter) → 4 KPI tiles → segmented mode switch with counts + export/create → **status rail tabs with live counts** → table (code + lifecycle rail under it, mode chip, status badge, numbers, dates) → pagination.
- Detail: header card (icon tile, code, status pill, mode chip, lifecycle rail, actions: edit, print manifest, record expense, delete) → horizontal **stage stepper** (done ticks, current numbered blue dot, rule lines) → "trip details" 4 inset tiles → KPI grid (customers, shipments, parcels, weight, income, profit).

## 6. Lebanon Arrival and Warehouse Distribution
- **Arrival** (`LebanonArrival/LebanonArrivalPage.tsx`): workflow strip (On the way → **Check in** → Unload → Hand to drivers) with the business rule as a note → 4 KPI tiles → inner tabs (On the way / Waiting / Checked in) with load cards → deliveries table with filters.
- **Distribution** (`WarehouseDistribution/WarehouseDistributionPage.tsx`): workflow strip (current: hand to drivers) → 4 KPI tiles → parcels grouped per driver in cards (no table).

## 7. Deliveries, Collections and Drivers
Screenshots: `deliveries-desktop-light.png`, `deliveries-mobile-dark.png`.
- **Deliveries & Collections**: workflow strip (Loads arrive → Hand to drivers → **Deliver and collect** → Hand over cash) → overview band "Delivery board" (9 states, click to filter; side figures needing attention, delivered) → 4 KPI tiles → counted status tabs (All, Ready, Assigned, Out, Delivered, Failed, Delayed, Rescheduled, Cancelled, Returned) → table shell (search row + area/driver/payment filters row + export) → table → a second "recent payments" table. Modals: record collection, delivery exception. Drivers signed in see a separate card-based job list (`DriverDeliveryCards.tsx`) inside the driver phone shell.
- **Drivers**: 4 KPI tiles (rings: share active, share of jobs on the road) → table → add/edit drawers. **Driver profile**: KPI tiles, tables of jobs and cash.
- **Driver cash hand-over** (`HandOver/HandOverPage.tsx`, `hand-over-desktop-light.png`): 4 money KPI tiles with hints → driver table (holding / missing / advances / owed, last hand-over) with a primary "Hand Over" button per row (disabled style when nothing to hand over) and "…" menu.

## 8. Customers, Customer Orders, Merchants
Screenshots: `customers-desktop-light.png`, `customers-mobile-dark.png`, `customers-detail-desktop-light.png`.
- **Customers**: 4 KPI tiles (rings: share active, share who owe) → actions (import CSV, export, print, primary "New Customer") → table shell with search + filters (+ "n active" pill and "Clear all") → table (desktop) / cards (phone) → edit drawer.
- **Customer profile**: back link → header card (avatar tile, code eyebrow, name in display weight, status badge, phone; actions: menu, primary "New Receiving", "New Shipment", "Customer Pays Us") → 3-column key/value grid → pill **sub-tabs** (Overview, Goods Received, Shipments, Deliveries, Payments, Invoices, Activity; active = filled primary pill) → "money overview" tiles (one dark feature card for current balance).
- **Invoices panel** (inside the profile): totals (invoiced / outstanding), invoice table with status badges, actions New Invoice / Print, void confirmation. PDFs: see Component Library §9.
- **Customer Orders** (source only, newest): list = table shell (`ui-card` + header band with `FilterToolbar` and a status `FilterSelect`, primary "New order") → `ui-table` (code link in mono, customer, description, merchants, deadline, status badge) → pagination; empty state is an inline icon + text (not `EmptyState`). Detail = summary blocks, receivings table, financial panel. **Uses undefined tokens and raw Tailwind palettes with OS-bound `dark:` variants** (Design System §9.2 #9 and #13).
- **Merchants / profile**: 4 KPI tiles (ring: share active) → table → drawers; profile with header card and tables. **Merchant payables**: currency tiles + table.

## 9. Accounting (Money, Payment history, Cashboxes, Expenses, Balances)
Screenshots: `money-desktop-light.png`, `money-desktop-dark.png`, `cashboxes-desktop-light.png`, `expenses-desktop-light.png`, `data-checks-desktop-light.png`.
- **Money (financial overview)**: alert rows (tinted full-width bars with icon and arrow: warning/danger) → 4 summary cards (owed to us, we owe, cash on hand, this month's profit — coloured figures by polarity, counts as captions) → "monthly trend" grouped bar chart (income/expenses/profit, theme chart tokens) beside "cash positions" (per-cashbox bars).
- **Payment history**: transfer action → status-rail tabs by party type (All accounts, Customers, Merchants, Drivers, Employees) → table shell (search + status filter) → table (party icon tile, type chip, code, phone, charged in red, paid in green, balance, last activity) → account drawer.
- **Cashboxes**: total cash card → grid of cashbox cards (icon, name, currency; "Current balance" in display weight; "No opening balance" warning pill; last count; links View daily · Ledger · Count cash). **Daily cashbox**: filter card (cashbox select 2fr, from/to dates) → KPI tiles → daily chart + table.
- **Expenses**: overview band "Spending this month" (count by office segments; amounts per office per currency as side figures) → summary row (dark headline figure + 3 KPI tiles) → charts → table → record drawer.
- **Balance checks** (settlements), **Customer balances** (debts, ring tiles), **Data integrity**: money-health band (ring "x/y all good", chips To fix / To look at / For information, "Run again") → one card per check (check/alert icon, title, explanation, "All good" or "n found · severity", example list).

## 10. Reports — `src/pages/Reports/*`
Screenshot: `reports-desktop-light.png`.
- Overview: title + availability line + data timestamp → 5 category tiles (icon, "n/n", label) → search → grouped report cards (icon tile, title, description, category + "date range" tags; coloured left accent).
- Detail: filters, KPI tiles (many), charts (Recharts bar/pie/line in chart tokens), tables, export/print. Report detail is the densest chart user (60 chart references).

## 11. Settings and administration
Screenshots: `settings-desktop-light.png`, `settings-desktop-dark.png`, `audit-desktop-light.png` (captured as Owner: shows the access-denied state, because the audit log is Admin-only).
- **Settings**: floating sticky section menu card (General, Pricing, Areas & Drivers, Goods Types, Expense Categories, Airports/Ports, Currencies, Numbering, Import/Export, Offline & Sync; Users & Access for admins) + content card (section header with icon tile, form grid 2–3 columns, primary "Save Changes"). On phones the menu becomes a top tab bar.
- **Audit log** (Admin): intro line → table shell (search + kind/what/date-range filters) → table with "Details" buttons. **Import data**: 5 upload cards (icon, title, description) + import history table with readable status badges. **Employees**: KPI tiles + table + drawers. **WhatsApp history** (source only, newest): own container (`max-w-7xl`, `p-4 md:p-6`, `text-xl` title) and raw Tailwind status colours — off-system (§9.2 #9). **System flow**: interactive flow canvas with its own stylesheet (`systemFlow.css`).
- **Access denied** (`ForbiddenPage.tsx`): centred card with amber gradient top edge, brand mark + solid warning chip, display title, explanation, "Back to the dashboard".

## 12. Phone layouts (all office screens)
Screenshots: `*-mobile-*.png`. Command bar wraps (menu button, title, compact utilities); module tabs scroll horizontally; KPI tiles 2 per row (labels truncate); overview bands stack (title → bar → chips → side figures); workflow strips swipe horizontally; filter rows move into a bottom sheet behind a "Filters (n)" button; tables scroll horizontally with edge fades (customers switch to cards); bottom bar always visible; no horizontal page scroll (verified on staging at 390px).

---

## Design strengths (observed)
1. One visual grammar everywhere (cards, chips, badges, tables) driven by tokens — dark mode is complete for all token-based screens.
2. Process framing (workflow strips) and "click the chart to filter" bands make dense operational lists understandable.
3. Numbers are the hero: display face, tabular figures, count-up, rings.
4. Motion is restrained and purposeful, and fully disabled under reduced motion.

## Weakest areas (observed)
Staging gate, driver phone shell, Customer Orders detail and WhatsApp History (off-system styling, undefined tokens); tables have no sorting; some module pages still mix older `SectionHeading`/`CardHeader` with the newer `Panel` header.
