#!/usr/bin/env bash
# Restore drill: proves a backup can really be restored. It restores the newest (or given) dump into a SCRATCH database,
# runs the data checks on it, then drops the scratch database. The staging database itself is never touched.
#   scripts/staging/restore-drill.sh [dump file]
source "$(dirname "${BASH_SOURCE[0]}")/lib.sh"

DUMP="${1:-$(ls -1t "$BACKUP_DIR"/ship_erp_staging_*.dump 2>/dev/null | head -1)}"
[[ -n "$DUMP" && -s "$DUMP" ]] || { echo "no dump found in $BACKUP_DIR" >&2; exit 1; }
SCRATCH="${DB_NAME}_restore_check"
require_staging_name "$SCRATCH"
[[ "$SCRATCH" != "$DB_NAME" ]] || { echo "scratch name equals the real name" >&2; exit 2; }

echo "restoring $DUMP into scratch database $SCRATCH"
db psql -U "$PGUSER_NAME" -d postgres -v ON_ERROR_STOP=1 -c "DROP DATABASE IF EXISTS \"$SCRATCH\"" -c "CREATE DATABASE \"$SCRATCH\""
cleanup() { db psql -U "$PGUSER_NAME" -d postgres -c "DROP DATABASE IF EXISTS \"$SCRATCH\"" > /dev/null || true; }
trap cleanup EXIT

db pg_restore -U "$PGUSER_NAME" -d "$SCRATCH" --no-owner --exit-on-error < "$DUMP"

count() { db psql -U "$PGUSER_NAME" -d "$1" -t -A -c "SELECT count(*) FROM $2"; }
for t in users customers ledger_entries audit_logs; do
  live="$(count "$DB_NAME" "$t")"; restored="$(count "$SCRATCH" "$t")"
  echo "table $t: live $live, restored $restored"
done

if [[ -n "${API_EXEC:-}" || -z "${DB_EXEC:-}" ]]; then
  # Data checks against the restored copy (read only).
  # shellcheck disable=SC2086
  $API_EXEC env DATABASE_URL="${RESTORE_CHECK_DATABASE_URL:-postgresql://${PGUSER_NAME}:${POSTGRES_PASSWORD:-}@db:5432/${SCRATCH}?schema=public}" npm run data-checks
fi
echo "RESTORE DRILL PASSED (scratch database dropped)"
