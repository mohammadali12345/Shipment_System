# Phase K — QA notes

Brief wrap-up audit (responsive, a11y, tests, intentional deferrals). No redesign scope.

## Responsive layout

- **Sidebar:** Desktop sidebar is `hidden lg:block` in `AppShell`; below `lg`, navigation uses the hamburger + overlay drawer (`TopHeader` menu button is `lg:hidden`). In-sidebar collapse/expand is available on large viewports (`Sidebar` collapse control is `lg:flex`).
- **Header:** `TopHeader` stacks on narrow widths (`flex-col` → `sm:flex-row`); date chip hides below `md`.
- **Tables:** `DataTable` wraps content in `overflow-x-auto` (`scrollbar-thin`) so wide grids scroll horizontally instead of breaking the shell.
- **Settings / Reports:** Section nav switches to horizontal tabs below `lg` (`SettingsPage`); Reports uses `xl:flex-row` for list vs preview.

**Spot-check expectation (existing Tailwind only):** Functional at **1440 / 1024 / 768 / 390** — content scrolls, mobile nav opens/closes, tables scroll horizontally where needed.

**Known issues (no fix in Phase K):**

- Very wide tables still require horizontal scroll on small phones (by design).
- Settings secondary nav is tab-only on small screens (two navigation patterns, both usable).
- Reports sidebar category badge counts (12 / 8 / 6) are decorative; the implemented report list is shorter.

## Accessibility

- **Modal (`Modal.tsx`):** Escape closes; backdrop and header close buttons have `aria-label`; dialog uses `role="dialog"`, `aria-modal="true"`, `aria-labelledby="modal-title"`. **No focus trap** or initial focus move — tab can reach background; acceptable for Phase K but noted for a future pass.
- **IconButton:** Requires `label` prop → `aria-label` + `title` on all audited header/icon usages.
- **Login:** Email/password use `FormField` labels; Phase K ties labels to controls via generated `id` / `htmlFor` in `FormField`.
- **TopHeader search:** Disabled with explicit accessible name (“Search not available in this version”) — not presented as working search.
- **Offline toggle (Settings):** Uses `aria-pressed`; switch could use a dedicated `role="switch"` in a later pass.

## Documents & exports

- Server coverage: `server/src/tests/phase-h-export.integration.test.ts` and related export/document cases in `phase-h5.integration.test.ts`.
- Gated by `RUN_DB_INTEGRATION=1` (CI sets this for the full server test run after migrate + seed).

## Import performance tests

- `server/src/tests/import-performance.test.ts`: the synthetic CSV perf cases (**1000 / 5000 / 10000** rows) are in `describe.skipIf(!runPerf)` and **skipped unless `RUN_IMPORT_PERF=1`**.
- A small smoke test (1000-row parse) always runs.

## CI (`.github/workflows/ci.yml`)

- **Present and sensible for backend-heavy gate:** Node 22, Postgres 16 service, `npm ci` (root + server), Prisma validate/generate, migrate deploy, seed, build server + frontend, ledger unit test, then **full server test suite** with `RUN_DB_INTEGRATION=1`.
- **Gap (intentional note):** No separate frontend unit/e2e job; frontend is build-only in CI.

## Placeholder / deferral audit (A / B / C)

| Class | Meaning | Examples |
|-------|---------|----------|
| **A** | Intentional deferral, honestly labeled | See list below |
| **B** | Partial / cosmetic / dead code | Unused `ComingSoonPage`; unused `MockDataContext`; decorative report counts |
| **C** | Misleading “works” UI | **Fixed:** Settings → Import customers button now navigates to `/customers` (was toast-only) |

### Remaining intentional **A** items

1. **Global header search** — disabled; accessible name states not available in this version.
2. **Notifications panel** — opens but shows empty state only (no notification feed yet).
3. **Settings → Airports / Ports / Currencies / Numbering** — read-only or display-only; copy explains limits (e.g. currency deletion not supported, numbering via server sequences).
4. **Settings → Import / Export** — documents that customer/merchant import lives on entity pages; historical workbook entities still require client review before adapters (`docs/client-workbook-ambiguities.md` et al.).
5. **AppShell page meta fallback** — unknown paths show subtitle “Page coming soon” until routed/meta added.
6. **Financial actions offline** — blocked with explicit error toast via `useOnlineOnlyAction` / provider behavior (see `docs/OFFLINE_PWA.md`).

## Accounts transfer wiring

- `TransferModal` is mounted on `AccountsPage` with `useCreateTransfer`, `handleCreateTransfer`, and open state from row/header actions — verified in Phase K audit.
