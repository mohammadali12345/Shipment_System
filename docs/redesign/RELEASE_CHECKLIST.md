# SKY CARGO — Release & deployment checklist (Control Tower redesign)

Nothing in this list has been executed. Every step that touches an online system needs the owner's explicit approval at that moment.

## A. Before asking for approval (local, done / to repeat right before release)
- [x] Work committed locally on `feature/sky-cargo-enhancements` (not pushed, not merged).
- [x] `npm run build` (TypeScript + Vite production build + PWA) passes.
- [x] `oxlint src`: 0 errors (warnings only, pre-existing files).
- [x] Server TypeScript check passes; server unit (231/231) and integration (513/513) suites pass against the isolated DB.
- [x] Playwright e2e against the isolated stack: 18 passed, 0 failed.
- [x] Visual check of every route, light + dark, desktop + phone (`scripts/capture-redesign.mjs`).
- [ ] Owner reviews screenshots / the local app and approves the design.
- [ ] Decide what happens to `vite.config.ts` (local proxy port 3002 — intentionally **not** committed).

## B. What this release contains
| Area | Change | Risk |
|---|---|---|
| Frontend | New design system, shell, dashboard, restyled shared components | Visual only; no business logic, routes or permissions changed |
| Frontend deps | `@fontsource-variable/plus-jakarta-sans`, `@fontsource/jetbrains-mono` (self-hosted fonts; Google Fonts CDN link removed) | Low; works offline |
| API | New **read-only** `GET /api/dashboard/analytics?days=7|30|90` (shipments, money, loads, receivings, deliveries, expenses this month) | Low; every block permission-gated, cached like other summaries |
| Database | **No migration in this release.** | — |
| Ops tooling | `scripts/cleanup/*` (not run anywhere real) and the read-only `report-test-config.sql` | None unless executed |
| Bug fixes | Delivered-today figure, edit forms losing typing, table remount on search, missing page titles | Low; covered by e2e |

Note: the isolated test DB was 8 migrations behind (`20261025…` → `20261031…`, all already committed earlier). Confirm staging/production are on all 30 migrations before release: `npx prisma migrate status`.

## C. Release steps (each needs approval)
1. **Freeze**: tell the client the time window; nobody enters data during it.
2. **Backups**: provider snapshot **and** `pg_dump -Fc` of the target database; verify with `pg_restore --list` (or restore to a scratch DB).
3. **Merge**: open a PR `feature/sky-cargo-enhancements → main`; review; merge only on approval.
4. **API (Render)**: deploy the merged commit; check `/health` and `/ready`; sign in; open Dashboard (analytics call returns 200).
5. **Frontend (Cloudflare Pages)**: deploy; hard-refresh; the PWA shows "update available" to existing users — accept it.
6. **Smoke test on the live URL** (read-only first): sign in as Owner, Finance, Turkey, Lebanon, Driver; open Dashboard, Shipments, Loads, Deliveries, Money, Settings; switch light/dark; phone width.
7. **Before the clean-up**: run `scripts/cleanup/report-test-config.sql` (read only) on the target and deactivate/rename test-made configuration; set company name in Settings.
8. **Optional, separately approved**: operational-data clean-up (docs/redesign/OPERATIONAL_DATA_CLEANUP_PLAN.md) — its own window, own backup, own confirmation phrase.

## D. Rollback
- Frontend: Cloudflare Pages → redeploy the previous deployment (one click).
- API: Render → roll back to the previous deploy. The analytics endpoint is additive; the old frontend ignores it.
- Database: no schema change in this release → nothing to roll back. If the clean-up was run: restore the dump taken by `run-cleanup.ps1`.

## E. After release
- Watch API error logs for `/api/dashboard/analytics` (500s) for 24h.
- Ask 2–3 users for feedback on phone layout and dark mode.
