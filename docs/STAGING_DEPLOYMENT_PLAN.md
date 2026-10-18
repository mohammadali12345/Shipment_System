# One-week staging deployment plan

Prepared 17/10/2026. **Nothing described here has been deployed or created.** It is a design and a checklist. Companion documents: `docs/PRODUCTION_REMEDIATION_PLAN.md` (what must be fixed first) and `docs/PRODUCTION_DECISIONS.md` (D-6 passwords and D-8 hosting must be answered before this plan can start).

## 0. Phase 7 status (18/10/2026): what is prepared, what is proven, what still needs a real server

Everything below was prepared **locally**. **No hosting account, server, domain, payment, public deployment or real-data transfer exists or was made.** Docker is not installed on the development computer, so the images were **not built here**; the CI job `supply-chain` builds them on every push, and the first real build happens on the staging server.

| Piece | File | Proven how |
|---|---|---|
| API image (runs as a normal user, health check on `/ready`) | `deploy/Dockerfile.api` | Not built yet (no Docker here). The server build it runs (`npm run build --prefix server`) was repaired and compiles; the compiled server was started in staging mode against a rehearsal database |
| Web image (production build + Caddy) | `deploy/Dockerfile.web` | Not built yet; the production build itself passes |
| Stack (db without published port, api, web on 80/443) | `docker-compose.staging.yml` | `phase-s7-staging-config` test: settings pass the server's own boot guards, db/api publish no port, only 80 and 443 open, no secret written in the file |
| HTTPS, gate (shared password), `/ready` open for the monitor, noindex, security headers | `deploy/Caddyfile` | Test of the file's structure only; **certificate, gate and headers can only be proven on the real address** (checklist 5) |
| Environment template (placeholders only) | `deploy/staging.env.example` | Test that it holds placeholders only |
| Staging seed (reference data, one test account per role, new random 20-character password each, forced change at first sign in, prints once, stores nowhere, never deletes, refuses unless `APP_ENV=staging` and the database name contains "staging") | `prisma/seed-staging.ts` | Rehearsed on a throw-away database: refuses without `APP_ENV`, refuses the wrong database name, creates accounts, second run creates no new passwords; the compiled server in staging mode accepted the new owner (must change password) and **rejected the development credentials** |
| Boot guards (short secret, plain http, insecure cookie, local database, wrong database name) | `server/src/config/env.ts` | `phase-x3` tests and a live refusal of three bad settings with the compiled server |
| STAGING banner on every page (also the sign-in page), driven by `/health` `environment` | `src/components/ui/StagingBanner.tsx` | Browser test `staging-banner` |
| Nightly backup (compressed dump, list-checked, 7 days kept, optional encrypted copy + your own offsite command) | `scripts/staging/backup.sh` | Rehearsed against a rehearsal database; the encrypted copy decrypts and lists |
| Restore drill (restore the newest dump into a scratch database, compare row counts, run the data checks, drop the scratch) | `scripts/staging/restore-drill.sh` | Rehearsed: counts equal, all 10 checks OK, scratch dropped |
| Uptime watchdog with alert command and disk check | `scripts/staging/check-uptime.sh` | Tested: healthy answer, dead address raises the alert text |
| Nightly data checks with alert | `scripts/staging/nightly-checks.sh` | Syntax-checked; same command as the checks above |
| Dependency audit, secret scan, compose validation and image build in CI | `.github/workflows/ci.yml` | `npm audit --omit=dev`: 0 vulnerabilities (screens and server) on 18/10/2026; the CI jobs run on the first push |
| Tester instructions and bug-report process | `docs/STAGING_TESTER_GUIDE.md` | Written for the owner and testers |

**Staging gate (section 8) on 18/10/2026:** (1) D-6 answered and built; D-8 **not answered**. (2) Remediation Phases 1, 2, 4a and 5a: done and tested in the software. (3) Pre-access checklist (section 5): the items that can be proven without a server are proven (no development credential works in staging mode, boot guards, `npm audit` clean, concurrency tests passed, banner visible, integrity checks clean on seeded data, restore rehearsed locally); the others need the real host (HTTPS and headers, port scan, gate, forced password change on the real address, uptime alert, first restore on the server). (4) Your go/no-go: waiting.

Still requires you (not done, and I will not do any of it without your approval): choose the host and create the account and server (D-8), the web address, the gate password, the alert recipients; then the steps in section 6 and the checklist in section 5, including the external port scan, certificate, uptime alert and the first restore drill **on the real server**.

---

## 1. What staging is for, and its rules

Goal: let the business owner use the system online for about a week, with test data, before paying for permanent hosting.

Non-negotiable rules (staging does **not** get weaker security or weaker financial safety than production):
1. A **separate database**, created only for staging. It can never be the real local database: the server refuses to start in staging if `DATABASE_URL` points to `localhost`/`127.0.0.1` or to a database name other than the staging one (a boot guard, Remediation Plan 5.6). The local PC database is also not reachable from the internet and stays that way.
2. **Synthetic business data only.** No real customer, merchant, shipment, payment or driver record unless you explicitly approve it in writing (see section 6).
3. **Unique secure credentials** for every tester, a **new** `JWT_SECRET`, new database password. The development password and all development secrets are never used. The shared development password is retired (D-6).
4. **Authorized testers only**: two locks (a shared gate, then a personal sign in).
5. **HTTPS only.**
6. Every P0 item of the remediation plan is done and re-tested first (the "staging gate", section 8).
7. A visible banner "STAGING, test data" so nobody mistakes it for the real system.
8. An easy path to paid production hosting (section 11) and a clean teardown (section 12).

## 2. Hosting options compared

Prices and free-tier terms change often. The figures below come from provider documentation and third-party summaries found on 17/10/2026 and **must be re-checked on the provider's own page before you sign up**. Eligibility rules (card required, region, one free database per account) are also **not verified** here.

| Option | What it gives | Limits that matter for us | Rough cost for the week | Verdict |
|---|---|---|---|---|
| **Render**, free web service plus free Postgres ([docs](https://render.com/docs/free)) | A free web service and a 1 GB free database | The free web service **sleeps after 15 minutes without traffic** and takes about a minute to wake; 750 free instance hours a month; the free Postgres **expires after 30 days** and is deleted after a 14-day grace period; no persistent disk on the free web service; upgrading the workspace does not remove these limits; paid web services start at $7 a month | $0 | Works for a one-week trial but the sleeping makes the first screen after a pause slow, which hurts a phone test. Not for production. |
| **Railway**, Hobby plan ([community pricing answers](https://station.railway.com/questions/what-will-i-get-in-5-hobby-plan-5-cre-5165e318)) | Web service and database on one platform, no sleeping on the paid plan | Hobby is reported as $5 a month including $5 of usage, then usage-based; third-party figures conflict, so verify on railway.com/pricing; a free trial may restrict databases | about $5 to $10 | Simplest all-in-one for a week. Easy to upgrade. Vendor-specific setup. |
| **Small virtual server (VPS)**, for example Hetzner ([price summaries](https://www.bitdoze.com/hetzner-cloud-cost-optimized-plans)) | A whole server you control: our app, the database and the web proxy in containers | Needs someone to administer it; summaries report the cheapest Hetzner plans around €4 to €6 a month after an April 2026 increase, and one source reports some cost-optimized plans temporarily unavailable, so check what can actually be created; you must handle updates and backups | about €1 to €3 prorated (usually billed hourly, capped monthly); plus a domain if you buy one | **Recommended.** Cheapest, no sleeping, and the same containers become production on a bigger server. |
| **Neon**, free Postgres ([plan limits](https://neon.com/faqs/free-plan-limits-and-quotas)) | A managed free database | 0.5 GB storage and 100 compute-hours a month per project; compute **suspends after 5 minutes idle** (a short wake on the next query) | $0 | Fine for a test database if the API runs elsewhere. Another moving part. |
| **Cloudflare Pages** and **Access** ([Pages limits](https://developers.cloudflare.com/pages/platform/limits), [community note on 50 free Access users](https://community.cloudflare.com/t/technical-sale-support/381562)) | Free static hosting for the React front end; Access can put an email one-time-code gate in front of the whole site | Pages: 500 builds a month, 25 MiB per file; the Access free plan is reported as up to 50 users; Access requires the site on a domain managed by Cloudflare | $0 (plus a domain) | A good **gate** and front-end host if you buy a domain. The API and database still need a host. |
| **Fly.io** ([pricing](https://fly.io/docs/about/pricing/)) | Small pay-as-you-go machines | New accounts get **no ongoing free allowance** (older plans only); the smallest machine is about $1.94 a month; managed Postgres is reported around $38 a month or more (third-party) | $5 to $40 | Not a good fit for staging. |
| An office PC or your own computer | Free | Power cuts, changing home IP address, no offsite backup, a security risk for the rest of the office network | $0 | **Not recommended.** |

Do not assume any free tier is suitable for production.

## 3. Recommended staging architecture

One small server (or one platform project) serving everything from **one web address**, so the browser talks to one origin (simpler cookies, no cross-origin rules).

```
Internet
   |  HTTPS (automatic certificate)
   v
[ Caddy reverse proxy ]  -- gate: shared password or email code
   |-- /          -> static React build (dist/)
   |-- /api/*     -> Fastify API container (port 3001, internal only)
                         |
                         v
                  [ PostgreSQL container ]  (internal network only, never published)
                         |
                  nightly dump -> offsite copy
```

- **Frontend:** the production build of the Vite app (`npm run build`, already working) served as static files by Caddy; `VITE_API_BASE_URL=/api`; the service worker is already configured not to cache API writes.
- **Backend:** the Fastify API in a container, listening inside the container network (needs the `HOST` setting, Remediation Plan Phase 5a), `trustProxy` on for the proxy only, `NODE_ENV=production`, `APP_ENV=staging`.
- **Database:** PostgreSQL 15 or 16 in a container with its own volume, a strong random password, reachable only from the API container; `prisma migrate deploy` creates the schema.
- **HTTPS:** Caddy obtains and renews a certificate automatically for the chosen web address; HTTP redirects to HTTPS; HSTS on.
- **Environment variables:** held only on the server in a file readable by the administrator (not in the repository, not in the images).

### 3.1 Environment variables (staging)

| Variable | Value | Notes |
|---|---|---|
| `NODE_ENV` | `production` | Turns on production behaviour and checks |
| `APP_ENV` | `staging` | Shows the banner; enables the boot guards |
| `DATABASE_URL` | to the staging database, internal host name | Boot guard rejects localhost and unexpected names |
| `JWT_SECRET` | new random value, at least 48 bytes | Never reused from local or production |
| `CORS_ORIGIN` | the exact staging address | Same-origin, so little needed |
| `COOKIE_SECURE` | `true` | |
| `TRUST_PROXY` | the proxy address only | So rate limits see the real visitor |
| `HOST` | `0.0.0.0` inside the container | New setting (currently hard-coded) |
| `LOG_LEVEL` | `info` | Logs exclude passwords and tokens (already redacted) |
| `VITE_API_BASE_URL` | `/api` | Build-time |

### 3.2 Secure authentication in staging
Unique random passwords per tester, shown once, forced change at first sign in, lockout after repeated failures, sign-in events in the audit log, the shared development password absent (D-6, Remediation Plan 5.1 and 5.2). Cookie-only httpOnly session (Secure, SameSite=Strict), no token in the browser's storage.

### 3.3 Access restrictions (layers)
1. **Gate at the proxy:** either HTTP basic authentication (one shared "gate" password given only to testers, different from their personal passwords) or, if you buy a domain and use Cloudflare, an email one-time-code gate (Access).
2. **Personal sign in** to the application with unique accounts (an Owner account for you; role-based test accounts for other testers; no real staff data).
3. `X-Robots-Tag: noindex` and a blocking `robots.txt`, so search engines do not list it.
4. Rate limiting and lockout (per IP and per account).
5. The database has no public port; only ports 80 and 443 are open (plus SSH by key, from the administrator's address if possible).
6. Optional later: restrict administrator routes to a short list of addresses (not practical for phones).

### 3.4 Backups
Nightly `pg_dump -Fc` of the staging database, kept for 7 days, plus a copy off the server (an encrypted copy to the administrator's computer or to object storage). A **restore drill on day 1** (restore the dump into a blank database and run the integrity checks) proves the backups are usable. Staging data is disposable, but the same procedure is rehearsed for production.

### 3.5 Monitoring
- An external uptime monitor calling `/ready` every 5 minutes (it checks the database), email alert to the people named in D-8.
- Container restart policy, a daily disk-space check, and error-level log review.
- The daily "data checks" (the integrity queries from the audit) run against staging each night; a failure sends an alert. This is how we detect any double posting during the owner's week.

## 4. Data policy for staging

| Data | Rule |
|---|---|
| Business records (customers, merchants, shipments, receivings, loads, payments, expenses, invoices) | **Synthetic only.** Either empty, so the owner enters records by hand following the manual guide, or loaded from a script with the guide's test data (`01-test-data.md`). Your choice. |
| Reference data (currencies, areas, goods types, airports and ports, pricing, cashbox names, numbering) | Recreated by the staging seed script. Copying your current values (not business records) is possible; please approve first because company name, phone and address are in settings. |
| Users | New accounts created by the staging seed with unique random passwords. No real staff emails unless a person agrees; role-based test addresses are enough. |
| **Real local records** | **Not copied**, unless you approve in writing. If you ever do, the P1 financial items (limits, reversals, backups) must be finished first, because real customers' names, phones and addresses are personal data. |

## 5. Pre-access security checklist (all must pass before the owner receives any link)

- [ ] All P0 items from the remediation plan are done and re-tested (Phases 1, 2, 4a, 5a).
- [ ] No development credential works anywhere in staging; the staging seed prints no password to a file.
- [ ] `npm audit --omit=dev` is clean (or every remainder documented).
- [ ] Boot guard test: the server refuses to start with a short secret, a missing `CORS_ORIGIN`, or a `DATABASE_URL` that points to `localhost` or to the wrong name.
- [ ] HTTPS valid; HTTP redirects; `Strict-Transport-Security` present; cookies are `Secure`, `HttpOnly`, `SameSite=Strict`.
- [ ] Database port not reachable from outside (external port scan).
- [ ] Gate works (without the gate password nothing loads); sign in works for each role; first-login password change is forced; lockout works after repeated failures; the driver cannot assign deliveries; the full authorization matrix passes against the staging address.
- [ ] Concurrency tests passed (collections and goods confirmation cannot double-post).
- [ ] Backup ran once and a restore into a blank database passed the integrity checks.
- [ ] Uptime alert tested (stop the app, an email arrives).
- [ ] The STAGING banner is visible on every page; no page shows a real record.
- [ ] A fresh copy of the integrity checks returns clean on the seeded data.

## 6. Deployment steps (to be run only after your approval; not executed)

1. Answer D-6 and D-8; choose the host; create the account, the server (or project) and the firewall (80 and 443 open; SSH by key only).
2. Choose the web address (the provider's free address, or a domain of about 10 to 15 USD a year, which also enables the email-code gate); point it to the server.
3. Install Docker on the server; fetch the code as a build artifact (no `.env` or backups inside).
4. On the server only, create the staging environment file: generate `JWT_SECRET` and the database password with a random generator; set the variables in 3.1.
5. Start the database container; run `prisma migrate deploy` (schema only; no data).
6. Run the staging seed (reference data, test accounts with random unique passwords); record the passwords once in your password manager and hand them to each tester by a different channel from the gate password.
7. Build and start the API, then Caddy; check the certificate.
8. Run the pre-access checklist (section 5), including the test suite's smoke subset and the authorization matrix against the staging address.
9. Enable the nightly backup, the offsite copy and the uptime monitor; run the restore drill.
10. Give the owner the address, the gate password and personal credentials; hand over the updated manual guide (`docs/manual-test`).
11. During the week: daily morning check (uptime, backup, integrity checks, new error logs); a shared findings log; no changes to the code unless a defect blocks testing, and every change is tested first on the isolated database.
12. At the end: export the findings; decide to tear down (section 12) or convert to production (section 11).

## 7. Estimated costs (indicative; confirm on the provider pages)

| Item | Estimate |
|---|---|
| Recommended: small VPS for the week | about €1 to €3 (prorated; a month is about €4 to €7) |
| Web address | free provider address, or about 10 to 15 USD a year for a domain (recommended for a stable address and the email-code gate) |
| Gate (basic authentication) | $0; email-code gate through Cloudflare Access $0 for up to 50 users (reported) |
| Backups: offsite copy | $0 to a few cents (your computer or a small bucket) |
| Uptime monitoring (free tier of a monitoring service) | $0 |
| Alternative: Railway Hobby | about $5 to $10 for the month (reported; verify) |
| Alternative: free tiers (Render web and database, or a free database with a free web host) | $0, with sleeping and limits |
| My work to prepare the stack | not a hosting cost; part of Phase 5a |

Permanent production later: roughly a slightly larger server (about €8 to €20 a month depending on the choice), a domain, an offsite backup store, a monitoring plan, and your administrator's time. Final numbers after D-8.

## 8. The staging gate and what must happen before the owner can access staging

Must be completed first:
1. D-6 answered (unique passwords, first-login change, lockout) and D-8 answered (host, administrator, alert recipients, budget).
2. Remediation **Phase 1** (row locks, unique indexes, one idempotency key per action, constraints), **Phase 2** (dependency upgrades, unique credentials, lockout, change-password, driver rights, N-1, authorization matrix, sign-in audit, `trustProxy`, rate limits, production configuration and boot guards), **Phase 4a** (negatives and malformed input rejected with clear errors) and **Phase 5a** (`HOST`, graceful shutdown, containers, proxy, HTTPS, basic backups and monitoring, STAGING banner).
3. The pre-access checklist in section 5 passes with evidence.
4. Your go/no-go.

What staging does **not** need: D-1 to D-5 features (reversals, limits, cash counts, delivery states). Testers will notice their absence; that is expected and listed in the owner's briefing.

## 9. What the owner should be told for the week
- This is a test copy with test data. Do not enter real customers.
- Nothing can be undone yet (no reversals), so use the manual guide and note mistakes in the findings log.
- Cash boxes may go negative until D-2 and D-3 are built; that is a known gap.
- Sign out when done; change your temporary password at first sign in; never share it.

## 10. Failure and rollback during the week
Images are tagged; a fresh dump is taken before any migration; a bad release is rolled back by starting the previous tag and restoring the previous night's dump if data changed. The restore drill in section 6 step 9 proves this works.

## 11. Path from staging to paid production
The same containers and Caddy file run production. Changes: a new server (or a bigger one), new secrets and a new database (never reuse staging's), the real web address, `APP_ENV=production`, unique passwords for real staff (and two-step sign in if approved), opening balances for cashboxes (D-3), the P1 features finished, backups with an offsite copy and a rehearsed restore, monitoring with named recipients, a named administrator, and staging kept as a pre-release test copy. If you decided to keep your current local records, a rehearsed migration from a backup of the local database is done on a copy first, with golden-total comparisons.

## 12. Teardown at the end of the week
Export the findings and any test reports; delete the server (or project) and the staging database and volumes; revoke the gate password and every tester account; delete the offsite backups and the staging secrets from the password manager; confirm the address no longer resolves. If converting to production instead, do not reuse staging data or secrets.
