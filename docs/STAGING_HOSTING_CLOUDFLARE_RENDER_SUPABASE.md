# Staging on Cloudflare Pages + Render + Supabase

This replaces the "one small server with Caddy" layout of `STAGING_DEPLOYMENT_PLAN.md` for the one-week client trial. The rules of that plan (separate database, sample data only, unique credentials, gate, HTTPS, banner, no indexing) still apply unchanged.

```
Client browser
   |  HTTPS, one address (the Cloudflare Pages address)
   v
Cloudflare Pages  -- static screens (React build)
   |        /api/*, /health, /ready are forwarded by a Pages Function (functions/) to Render
   v  HTTPS
Render web service (Fastify API, free plan)   <- also enforces the staging gate password
   |  TLS, Supabase session pooler (port 5432)
   v
Supabase PostgreSQL (separate staging-only project, sample data only)
```

## Why the API is reached through the Pages address

Sign-in uses a `SameSite=Strict`, `httpOnly`, `Secure` cookie plus an Origin check. A browser would not send that cookie to a different site (the Render address). With the forwarding Function the browser only ever talks to one address, so cookies stay first-party, CORS is not involved, and the security settings stay as strict as they are.

## The two locks

1. **Gate** (first lock, shared with the testers): until the gate password is entered, the **API itself** answers `401 GATE_REQUIRED` to every `/api` request except the gate's own routes. Calling the Render address directly therefore gets nothing either. The password is never stored: only its Argon2 hash is set on Render (`STAGING_GATE_PASSWORD_HASH`). 8 wrong guesses per minute per address are allowed.
2. **Personal sign-in** (second lock): unique accounts per role, a new random password each, forced change at first sign-in, lockout after repeated failures. Admin is the highest authority; the Owner holds a smaller explicit list.

Also: `X-Robots-Tag: noindex` and `robots.txt` (no search engines), a STAGING banner on every page, security headers (`public/_headers`).

## What each service needs

| Service | Setting | Where |
|---|---|---|
| Supabase | A new project used only for staging; the **session pooler** connection string (port 5432). Never the local database. | Supabase dashboard |
| Render | The Blueprint `render.yaml`; secrets typed in the dashboard: `DATABASE_URL`, `STAGING_DATABASE_HOST`, `JWT_SECRET` (48+ random characters, new), `CORS_ORIGIN` (the exact Pages address), `STAGING_GATE_PASSWORD_HASH` | Render dashboard |
| Cloudflare Pages | Project `ship-erp-staging`; build output `dist`; the plain variable `API_ORIGIN` (the Render address, in `wrangler.toml`). `functions/` is the forwarding Function; `public/_headers`, `_redirects`, `_routes.json` are copied into the build. | Cloudflare dashboard / `wrangler` |

## Preparing the staging settings on your computer

```
node scripts/staging/setup-database.mjs --init        # creates .env.staging (git-ignored) with a fresh random JWT_SECRET
# open .env.staging and paste the Supabase session pooler URL and its host
node scripts/staging/make-gate-hash.mjs               # asks for the gate password (hidden) and saves only its hash
node scripts/staging/setup-database.mjs --check       # checks the settings and the connection (changes nothing)
node scripts/staging/setup-database.mjs --with-demo   # migrations + reference data + test accounts + sample business data
```

The passwords of the new test accounts are written to `staging-credentials.local.txt` (git-ignored), never printed. Copy them to your password manager and delete the file. To start the trial again from nothing: `--reset --yes-wipe-staging --with-demo` (refuses anything that is not the confirmed staging database).

Migrations are applied only from a trusted computer with this script, never by the running service, so two instances can never run them at once.

## Free-plan facts to know (checked 18/10/2026; verify on each provider's page)

- **Render free web service** sleeps after 15 minutes without requests; the first request afterwards takes about a minute (the gate screen says "waking up" and keeps trying). 750 free instance hours per month. Local files are not kept across restarts (the import centre's temporary upload file is lost on a restart; the person simply uploads again). A free uptime monitor calling `/ready` every 5 minutes also keeps it awake during the trial.
- **Supabase free** projects are paused after one week of inactivity (it is active during the trial), include 500 MB of database, and do not include automatic backups: use the backup procedure in `STAGING_RESET_AND_BACKUP.md`.
- **Cloudflare Pages free**: unlimited static requests; Function calls count against 100,000 requests per day; 500 builds per month. Cloudflare's published terms contain no ban on commercial use of free services, but they let Cloudflare end free services at its discretion, with no liability: acceptable for a one-week trial with sample data.
