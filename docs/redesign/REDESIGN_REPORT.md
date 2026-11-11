# SKY CARGO — "Cargo Control Tower" redesign: completion report

Date: 11/11/2026 · Branch: `feature/sky-cargo-enhancements` (local only, not pushed/merged/deployed)

> **Benchmark image:** the HashMicro screenshot you referenced never reached me (no image was attached in either message). The design was benchmarked against the general HashMicro enterprise style only. Please attach it again if you want a closer comparison.

## 1. What changed

### Design system (affects every module)
- New light theme (porcelain workspace, white instruments, ink text, cobalt action, aqua movement, amber attention) and a separately designed dark "night operations" theme. All ~200 tokens redefined; component code reads tokens, so every page moved with it.
- Typography: Plus Jakarta Sans (display/headings), Inter (UI), JetBrains Mono (codes) — **self-hosted**; the Google Fonts CDN link added by the earlier attempt was removed (the app must work offline / in the office without internet).
- Larger radii, layered soft shadows, faint radar grid on the canvas, **pointer-tracked card lighting** (one document listener; off for touch and reduced motion), gradient icon tiles, pill status capsules, refined tables (header, zebra, hover rail), animated focus rings, drifting highlight on the active nav item, sheen on the hero card.

### Shell
- Floating glass sidebar dock with per-module gradient tiles, lit active pill, page "track" with dots, collapsible to an icon rail, role label in the account card.
- Floating command bar: breadcrumb (SKY CARGO › module), title, search (Ctrl K), theme, notifications, date, sync status, profile — all previous functions kept.
- **Module tabs** under the title (e.g. Receivings · Shipments · Loads · Lebanon Arrival) with a sliding indicator — permission-filtered like the sidebar.
- **Phone bottom bar** (first four permitted modules + Menu) and the slide-in menu.

### Dashboard ("Control Tower")
- Hero band: greeting, live headline, every quick action the role may start, **animated Turkey→Lebanon corridor** (air arc / sea lane with moving aircraft and vessel, real air/sea counts), and **7 journey stations** (Turkey warehouse → Loading → In transit → Arrived → At the depot → Out for delivery → Delivered) with counts, share bars, click-through.
- KPI cards with **ring gauges** (share delivered, air share) and trend lines (delivered/received per day).
- **Money flow** area chart (money in vs costs, per currency, 7/30/90 days), **Shipment flow** bars, **"Where shipments are"** donut, **Cash position** (largest 6 cashboxes + what is owed), this-month finance cards, the per-office work queues, a **load board** (cards with lifecycle rail, actions menu, detail drawer), outstanding balances with bars, and a Payments/Activity feed.
- Every number comes from stored records. New **read-only** endpoint `GET /api/dashboard/analytics` (permission-gated: shipments block needs `shipments:read`, money block `finance:sensitive`; drivers get nothing).

### Defects found and fixed along the way
| Defect | Effect | Fix |
|---|---|---|
| `.app-canvas > *` set `position: relative` and overrode `fixed` | phone overlays/bottom bar became page columns, squeezing content | rule now skips `.fixed` |
| `text-[var(--type-…)]` read as a **colour** by Tailwind v4 | form labels, KPI and page-title sizes silently lost | `text-[length:var(…)]` |
| Isolated test DB 8 migrations behind | Receiving, Shipments, Deliveries, Expenses, Settings… returned 500 locally | `prisma migrate deploy` on the test DB only, after a backup |
| Permission matrix doc stale (16 routes missing) | documentation drift | regenerated from route definitions |
| Shipment-flow axis clipped labels ≥ 100 ("320" showed as "20") | misleading chart | wider axis + compact labels |
| e2e `offline-drafts` simulated failure hard-coded to port 5173 | test never injected its failure on the required port 5175 | port-agnostic route pattern |

## 2. Preserved business workflows (verified)

Nothing in routes, permissions, API contracts, forms, fields, calculations or data was removed or simplified. Evidence:

| Workflow / module | How verified |
|---|---|
| Sign-in, sessions, lockout, password change/reset, driver login | Server auth suite (27/27, see §3); e2e sign-in in every spec |
| Role-based access to every route | Server permission suite (`phase-x2`): every route declares a permission or is documented; drivers limited to own jobs |
| Dashboard: quick actions per role, load status changes (On the way / Loading / Arrived), load / payment / account drawers | Same handlers and mutations kept; menu + drawer exercised in the browser |
| Turkey receiving → shipment → load → arrival → distribution → delivery → collection → hand over | Server end-to-end phase tests + Playwright business flow (§3) |
| Customers, merchants, merchant payables, customer balances, employees, drivers | All pages opened (desktop/phone, light/dark) with zero browser errors; e2e customers module |
| Money: financial overview, payment history, cashboxes, daily cashbox, expenses, transfers, balance checks, data integrity | Pages opened, zero errors; finance/decimal/collections server suites |
| Reports, exports, import centre, audit log, settings, system flow | Pages opened, zero errors; export server suite; e2e system-flow |
| Offline drafts and sync queue | e2e offline specs (§3) |

## 3. Test results (local, isolated test database only)

| Check | Result |
|---|---|
| `npm run build` (tsc + Vite + PWA) | **Pass** |
| `oxlint src` | **0 errors** (warnings in files not touched by the redesign, plus one pre-existing pattern in Sidebar auto-expand) |
| Server `tsc --noEmit` | **Pass** |
| Server integration suite (vitest, isolated DB) | Full run: 218 passed, 13 failed, 285 skipped. 1 failure was mine (new route not documented in the permission test) → **fixed**. The other 12 were timeouts/stack errors under load (Argon2 hashing while dev servers ran). Re-run in isolation: permissions + concurrency **56/56 pass**, auth **27/27 pass three times**. |
| Playwright e2e (isolated stack 5175 → API 3002 → DB 5433) | **18 passed, 0 failed, 3 skipped** (by their own conditions) on the final full run. A first run had 6 failures, all `CSRF_BLOCKED`: the API had been started with `.env`'s `CORS_ORIGIN=5173` instead of the isolated stack's 5175 (environment, not code). One further failure was a pre-existing test bug (simulated outage hard-coded to port 5173) → fixed to `**/api/customers`. |
| Visual sweep | 27 routes × light/dark × desktop/phone captured; 0 page errors, 0 console errors after the test DB migration |
| Empty database | Cleared rehearsal copy: services return zeros; every dashboard panel shows its empty state |

## 4. Outstanding limitations
- **HashMicro image not seen** (see top).
- Module pages inherit the new system (tokens, cards, tables, forms, drawers, tabs) but their **internal layouts were not individually re-composed** like the Dashboard; each still has its existing structure. That is the next step if you want bespoke layouts per module.
- Charts depend on history: on a fresh (empty) database the trend charts are flat until data accumulates.
- Test data in the isolated DB contains fuzz values (goods types `-1`, `1e999`, 95 test cashboxes); they show up in screenshots and are not a UI defect.
- Lint warnings that pre-date this work were not refactored.
- Screenshots (78 PNGs, ~57 MB) are in `docs/redesign/screenshots/` with an `index.html` to browse them; **not committed** (size).
- The 5 pre-existing lint warnings and 1 Sidebar auto-expand warning remain.

## 5. Related documents
- `docs/redesign/OPERATIONAL_DATA_CLEANUP_PLAN.md` — safe, rehearsed path to an empty operational database.
- `docs/redesign/RELEASE_CHECKLIST.md` — release, deployment and rollback steps.
- `scripts/capture-redesign.mjs` — reproduce the screenshots (isolated stack only).
