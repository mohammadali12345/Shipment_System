# Staging: backups, restore, reset and recovery

Everything here is for the STAGING system only (Supabase staging project, sample data). Nothing touches the local or any real database.

## What backups exist

| Item | Free-plan reality |
|---|---|
| Supabase automatic backups | **Not included on the free plan.** Do not rely on them. |
| Our backup | `scripts/staging/backup-staging.mjs`: a complete logical copy of every table (JSON lines, one file per table) plus a manifest with row counts, written to `backups/staging/<time>/` on your computer (git-ignored). |
| Restore check | `scripts/staging/restore-staging-check.mjs <backup folder>`: restores the copy into a **scratch database on your own computer** (never the live staging database), compares the row counts with the manifest and runs the data checks. |

Take a backup before anything risky, and once a day during the trial (it takes seconds).

## Backup

```
node scripts/staging/backup-staging.mjs
```

It reads `.env.staging`, refuses anything that is not the confirmed staging database, only reads, and writes the files. Passwords are never printed; the files contain the sample data and the account hashes, so keep them private.

## Restore drill (proves a backup works)

```
node scripts/staging/restore-staging-check.mjs backups/staging/<time>
```

The scratch database name must contain `staging` and the host must be this computer (`ISOLATED_DATABASE_URL` in `.env.isolated`); the script refuses the live staging database.

## Safe reset to a clean start

```
node scripts/staging/backup-staging.mjs
node scripts/staging/setup-database.mjs --reset --yes-wipe-staging --with-demo
```

Wipes every staging record (the schema and migration history stay), recreates the reference data, the test accounts (new random passwords, in `staging-credentials.local.txt`) and the sample data. It refuses any database that is not the confirmed staging database, so the local and real data cannot be reached.

## Recovery after a problem

1. Render service stopped or sleeping: open the screens; the gate page says "waking up" and retries. A free uptime monitor on `/ready` keeps it awake.
2. Supabase project paused (after a week without any use): restore it in the Supabase dashboard (no data is lost), then run `setup-database.mjs --check`.
3. Wrong or damaged sample data: reset as above.
4. A bad release: in Render use "Rollback" to the previous deploy; in Cloudflare Pages use the previous deployment. Take a backup first.

## Where to look when something fails

- Render dashboard -> the service -> Logs (structured, no passwords or tokens: they are redacted).
- Cloudflare Pages -> the project -> Deployments / Functions logs.
- Supabase dashboard -> Logs.
- Reporting a bug: `docs/CLIENT_STAGING_TEST_GUIDE.md`, section "How to report a problem".
