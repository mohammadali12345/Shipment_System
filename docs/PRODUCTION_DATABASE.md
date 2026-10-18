# Production database (PostgreSQL)

This app uses Prisma with PostgreSQL. Production must use a managed or self-hosted PostgreSQL instance—not SQLite or ad-hoc `db push` on live data.

## `DATABASE_URL`

Set in the server environment (see root `.env.example`). Typical production URL shape:

```text
postgresql://USER:PASSWORD@HOST:5432/ship_erp?schema=public&connection_limit=10&sslmode=require
```

- **User/password**: dedicated application role with least privilege (not superuser).
- **`connection_limit`**: cap Prisma pool size per API instance (adjust for replicas and DB `max_connections`).
- **`sslmode=require`**: use TLS to the database when the provider supports it (many clouds require it).

Validate locally before deploy:

```bash
npx prisma validate
```

## Migrations: use `migrate deploy`, not `db push`

On every release, apply committed migrations only:

```bash
npm run db:migrate:deploy
```

Do **not** run `prisma db push` against production. `db push` bypasses migration history and is for prototyping only.

## Backup before migrate

Always take a backup immediately before applying migrations to a database that holds real data:

```bash
npm run db:backup
# or: ./scripts/backup-db.sh
```

See [POSTGRES_BACKUP_RESTORE.md](./POSTGRES_BACKUP_RESTORE.md) for restore and retention.

## Migration-before-release checklist

1. Review new migration SQL in `prisma/migrations/` in CI or a PR.
2. Restore production-like data to a staging DB (or clone).
3. Run `npm run db:migrate:deploy` on staging; smoke-test the app.
4. **Backup production** (`npm run db:backup`).
5. Run `npm run db:migrate:deploy` on production during a maintenance window if needed.
6. Hit `GET /ready` (database probe) and critical API paths.
7. Keep the backup until the release is verified stable.

## Connection pooling

- One Node API process = one Prisma pool. Scale horizontally by running multiple API instances each with a modest `connection_limit`.
- If you use PgBouncer or a pooler, follow your provider’s Prisma + pooler documentation (often `pgbouncer=true` or a separate direct URL for migrations).

## SSL

Append `sslmode=require` (or your provider’s required mode) to `DATABASE_URL` when connecting over the public internet. Managed Postgres offerings usually enforce TLS by default.
