# Staging on Vercel + Render + Supabase

This replaces the "one small server with Caddy" layout of `STAGING_DEPLOYMENT_PLAN.md` for the one-week client trial. The rules of that plan (separate database, sample data only, unique credentials, gate, HTTPS, banner, no indexing) still apply unchanged.

```
Client browser
   |  HTTPS, one address (the Vercel address)
   v
Vercel  -- static screens (React build)
   |        /api/*, /health, /ready are forwarded by vercel.json to Render
   v  HTTPS
Render web service (Fastify API, free plan)
   |  TLS, Supabase session pooler (port 5432)
   v
Supabase PostgreSQL (separate staging-only project)
```

Why the API is reached through the Vercel address: sign-in uses a `SameSite=Strict`, `httpOnly`, `Secure` cookie plus an Origin check. A browser would not send that cookie to a different site (the Render address). With the forwarding rule the browser only ever talks to one address, so cookies stay first-party, CORS is not involved, and the security settings stay as strict as they are.

## What each service needs

| Service | Setting | Where |
|---|---|---|
| Supabase | A new project used only for staging; a database role `prisma` with its own password; the **session pooler** connection string (port 5432). Never the local database. | Supabase dashboard |
| Render | The Blueprint `render.yaml`; secrets typed in the dashboard: `DATABASE_URL`, `STAGING_DATABASE_HOST`, `JWT_SECRET` (48+ random characters, new), `CORS_ORIGIN` (the exact Vercel address), `STAGING_GATE_PASSWORD_HASH` | Render dashboard |
| Vercel | Import the repository; framework Vite; build `npm run build`; output `dist`. `vercel.json` holds the forwarding rules and security headers. No environment variables are needed (the screens call `/api` on their own address). | Vercel dashboard |

## Migrations

Applied once, from a trusted computer, against the Supabase **session pooler** URL, never by the running service:

```
DATABASE_URL="<supabase session pooler url>" npx prisma migrate deploy
```

Then the staging seed (reference data, test accounts, sample data) runs the same way. Both refuse to touch a database that is not confirmed as the staging one.

## Free-plan facts to know (checked 18/10/2026; verify on each provider's page)

- **Render free web service** sleeps after 15 minutes without requests; the first request afterwards takes about a minute. 750 free instance hours per month. Local files are not kept across restarts (the import centre's temporary upload file is lost on a restart; the person simply uploads again).
- **Supabase free** projects are paused after one week of inactivity, include 500 MB of database, and do not include automatic backups: use the backup script in this repository.
- **Vercel Hobby** is for non-commercial personal use. A client business trial is commercial use, so Pro (about 20 USD per seat per month) or another host is needed. See the options in the deployment report.
