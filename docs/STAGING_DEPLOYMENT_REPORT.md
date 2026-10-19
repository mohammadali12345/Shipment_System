# Staging deployment report (one-week client trial)

Date: 19/10/2026. This is a **test system with sample data**, not the real production system.

## 1. Where it is

| What | Address / status |
|---|---|
| **Client testing address** | **https://ship-erp-staging.pages.dev** |
| Screens | Cloudflare Pages, free plan, project `ship-erp-staging` (live) |
| API | Render, free plan, Frankfurt, `ship-erp-staging-api` (live, deployed from the private GitHub repository) |
| Database | Supabase PostgreSQL, free plan, **Tokyo**, a separate staging-only project (22 migrations applied) |
| Source code | Private GitHub repository `mohammadali12345/Shipment_System`, branch `main`; the deployed version is commit `722d884` (later commits are tests and documents only) |

Traffic path: browser -> Cloudflare Pages (HTTPS) -> a Pages Function forwards `/api` -> Render API -> Supabase over TLS. The browser only talks to one address, so the sign-in cookie (HttpOnly, Secure, SameSite=Strict) stays first-party.

## 2. Security verification (all done on the live addresses)

- **Gate (first lock):** the API itself answers `401 GATE_REQUIRED` to every `/api` request until the shared gate password is entered, both through Cloudflare and when the Render address is called directly. Only a hash of the gate password exists on the server. Wrong guesses are rate limited; forged cookies are refused; the cookie is HttpOnly, Secure, SameSite=Strict.
- **Personal sign-in (second lock):** six unique accounts (Admin, Owner, Turkey, Lebanon, Finance, Driver) with new random passwords that must be changed at first sign-in (verified end to end in a real browser). The old local development accounts do not exist on staging. A wrong password and an unknown account give the same message.
- **Sessions:** server-side; after sign-out the old cookie is refused; a request from another website is refused (CSRF).
- **Roles:** Admin is the highest authority; the Owner cannot manage users, read the audit log, reverse money or move cash unless the Admin grants it. Every role and route combination tested in `scripts/staging/live-test.mjs` behaved as designed.
- **No search engines** (`noindex`, `robots.txt`), a STAGING banner on every page, security headers, injection-style requests blocked at the Cloudflare edge.
- **Secrets:** none in GitHub (checked: the real database address and password, the JWT secret, the gate hash and the gate password appear in no file or commit of the repository). Secrets live only in Render's settings and in git-ignored files on the owner's computer.
- **The local system:** never connected to staging. The local database (8 accounts, 6 receivings and shipments) and the original Git history are untouched.

## 3. Test results (final state, 19/10/2026)

| Test | Result |
|---|---|
| Server tests (isolated database) | 53 files, **499 passed**, 3 skipped, 0 failed |
| Live API suite before the final reset (`live-test.mjs`: gate, sign-in, roles, workflow, errors) | **133 / 133** |
| Live read-only suite after the final reset (gate, sign-in, roles, errors) | **73 / 73** |
| Full workflow on the live system | goods funding with commission, shipment, load, arrival, delivery, collections (partial, full, over-collection refused, double submit: exactly one wins), driver hand-over, customer and merchant payments, merchant overpayment refused, negative cashbox refused, transfer, expense, employee advance, **invoice and 3 PDFs (real PDF files)**, reports, Admin reversal (a second reversal is refused), audit log, search, pagination |
| Real browser, desktop | Home, sample customers, invoice PDF download, refresh on a nested page, a customer payment through the screen, reports: passed |
| Real browser, phone (390 px) | 13 screens, no sideways scrolling, form usable, staging label visible: passed (also after the reset) |
| Temporary-password flow in a browser | gate, sign-in, "Choose your password", app opens, new password works: passed |
| Data integrity checks on the staging database | **10 / 10 OK** (before and after the reset) |
| Persistence across a Render restart | data fingerprint **identical** (34 tables, same rows, ledger and cashboxes) |
| Backup and restore | backup of the live staging database restored into a scratch database: 36 tables, rows equal, checks OK |

Financial reconciliation: the sample data reproduces exactly the balances of the clean rehearsal (Turkey cashbox 16,885.00 USD, Lebanon cashbox 11,845.00 USD); every customer ledger adds up.

## 4. Sample data (after the reset)

12 customers, 5 merchants, 4 drivers, 4 employees, 18 receivings, 16 shipments, 4 loads (two arrived and ready, one on the way, one loading), 9 deliveries, 2 collections, 3 invoices, 10 expenses (one reversed), 1 cash count, 74 ledger entries. Every name says "(Demo)". My test records were removed by the approved reset; a safety backup was taken first.

## 5. Performance (free plans, database in Tokyo)

Each database query costs about half a second from Render to Tokyo, so pages are slower than on a normal setup. After the fixes (parallel queries, one grouped query instead of one per row, a 15-second summary cache that every saved change empties):

| Screen | At the start | Now |
|---|---|---|
| Home "today", alerts, dashboard | 9.7 s, 7.2 s, 5.4 s | 0.3 to 0.6 s once warm (about 3 to 5 s the first time) |
| Accounts, debts | 12.6 s, about 25 s | 3 to 5 s, about 5 s |
| Customers, receivings, loads, cash | 1 to 4 s | 1 to 2.4 s |
| Shipments, deliveries, merchants, drivers, collections | 3 to 4 s | 3 to 4 s |
| Sign-in | 5.6 s | about 4 s (password hashing on a very small free CPU) |

The first request after the free Render service has slept (15 minutes without use) takes up to a minute; the access page says "waking up" and keeps trying. A free uptime monitor on `/ready` every 5 minutes keeps it awake.

## 6. Configuration checklist

Render environment: `NODE_VERSION=22`, `NODE_ENV=production`, `APP_ENV=staging`, `HOST=0.0.0.0`, `COOKIE_SECURE=true`, `TRUST_PROXY=true`, `LOG_LEVEL=info`, and the secrets `DATABASE_URL` (Supabase session pooler, port 5432), `STAGING_DATABASE_HOST`, `JWT_SECRET`, `CORS_ORIGIN=https://ship-erp-staging.pages.dev`, `STAGING_GATE_PASSWORD_HASH`. Build: `npm ci --include=dev && npm ci --include=dev --prefix server && npm run build --prefix server`; start: `node server/dist/index.js`; health check `/ready`; auto-deploy off (deploys are manual). The server refuses to start without the gate hash, with a short or placeholder secret, a plain-http origin, insecure cookies, a local database, or a database that is not confirmed as the staging one. The connection pool is capped at 10 (Supabase's free pooler allows about 15 connections in total).

Cloudflare Pages: `wrangler.toml` (`API_ORIGIN`), `functions/` (forwarding), `public/_headers`, `_redirects`, `_routes.json`.

## 7. Known limitations (free plans, no cost was incurred)

- **Speed:** see section 5. The only real fix is a Supabase project in Frankfurt; a second free project is not possible on the owner's account (a paid project, or a Render service in Singapore, would also help).
- **Render free:** sleeps after 15 minutes; 750 free hours a month; no persistent disk (an import upload is lost on a restart; the person uploads again).
- **Supabase free:** no automatic backups (use `scripts/staging/backup-staging.mjs`; a restore drill is proven); the project is paused after one week without any use; about 15 simultaneous connections in total, so tools run from a computer must use small pools.
- **Offline mode:** work saved offline is erased if the sign-in expires and the person signs in again (decision Q-1); a customer created offline cannot be chosen in "Receive goods" until it has been sent (Q-2).
- Approval limits are not set (no number was invented).
- Five disabled QA accounts (`@qa.shiperp.test`) remain in the database for the audit trail; they cannot sign in.

## 8. Remaining actions for the owner

1. Open the two private files on your computer (`staging-gate-credentials.local.txt` for the access password, `staging-credentials.local.txt` for the six account passwords), copy them to a password manager, then delete both files.
2. Give the client the address, the **access password** (the gate) and one personal account per role **through two different channels**.
3. Optional: a free uptime monitor on `https://ship-erp-staging.pages.dev/ready` every 5 minutes (keeps Render awake and alerts you).
4. Take a backup once a day: `node scripts/staging/backup-staging.mjs`.
5. At the end of the week: export the findings, then tear down (delete the Render service, the Cloudflare project and the Supabase project) or plan production (new secrets, new database, real address, `APP_ENV=production`).

## 9. Decision

**GO** for the one-week client trial of the staging system, on the conditions in section 8. It is **NO-GO for real production** (unchanged from the final production readiness report: real credentials, hosting, region and the open money-policy questions still need decisions).
