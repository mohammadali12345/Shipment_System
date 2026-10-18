# PostgreSQL backup & restore runbook

Operational guide for Ship ERP PostgreSQL. Backups protect migrations, imports, and human error. **Never overwrite an existing backup file silently.**

## Prerequisites

- `DATABASE_URL` in project `.env` (same string the app uses)
- PostgreSQL client tools on PATH: `pg_dump`, `pg_restore`, `psql`

## Manual backup

From the project root:

```bash
npm run db:backup
```

Or run the script directly:

```bash
./scripts/backup-db.sh
```

The script:

- Writes `backups/ship_erp_YYYYMMDD_HHMMSS.dump` (custom format, `-Fc`)
- Creates `backups/` if missing
- **Exits with an error** if the target file already exists

Equivalent one-liner (unique filename each time):

```bash
mkdir -p backups
pg_dump "$DATABASE_URL" -Fc -f "backups/ship_erp_$(date +%Y%m%d_%H%M%S).dump"
```

### When to backup

- Before **every** production migration (`npm run db:migrate:deploy`)
- Before large data imports or client cutover
- Before experimental SQL or one-off fixes on shared environments

## Scheduled backups (cron example)

Run nightly from the project directory as a user that can read `.env` and write `backups/`:

```cron
0 2 * * * cd /opt/shipment-system && ./scripts/backup-db.sh >> /var/log/ship-erp-backup.log 2>&1
```

Use your platform’s scheduler (systemd timer, Kubernetes CronJob, cloud backup) in production instead of ad-hoc cron when possible.

## Retention

Keep at least **7 daily** backups on small deployments; **30 days** for production with client data. Prune old files explicitly:

```bash
find backups -name 'ship_erp_*.dump' -mtime +30 -delete
```

Store copies off-server (object storage, second region). A dump on the same disk as the database is not disaster recovery.

## Restore (destructive)

Restore **replaces** objects in the target database. It does not merge rows. Confirm the target DB name and URL before running anything.

```bash
pg_restore -d "$DATABASE_URL" --clean --if-exists "backups/ship_erp_YYYYMMDD_HHMMSS.dump"
```

For a fresh empty database:

1. Create the database and role.
2. Run `npm run db:migrate:deploy` **or** restore into an empty DB (restore may recreate schema from the dump—prefer restore-then-verify on a clone first).

**Never** drop production to “retry” an import; restore from backup or use a clone.

## Restore verification

After restore on a non-production clone:

```bash
psql "$DATABASE_URL" -c "SELECT COUNT(*) AS users FROM \"User\";"
psql "$DATABASE_URL" -c "SELECT 1 AS ok;"
```

Compare counts to expectations (or to pre-restore notes). Run application smoke tests and `GET /ready`.

## Staged migration (historical imports)

1. Test copy / seeded DB — engine + fixtures only  
2. Small historical sample + reconciliation  
3. Larger import after sign-off  
4. Full approved migration  

See also [PRODUCTION_DATABASE.md](./PRODUCTION_DATABASE.md).
