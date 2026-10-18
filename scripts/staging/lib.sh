#!/usr/bin/env bash
# Shared settings for the staging operations scripts. Everything can be overridden from the environment.
#
# On the staging server the scripts talk to the database container through Docker Compose.
# For a rehearsal on a developer machine, set DB_EXEC="" and PGHOST / PGPORT / PGUSER / PGPASSWORD (plain pg_dump / psql).
set -euo pipefail

STAGING_ROOT="${STAGING_ROOT:-$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)}"
COMPOSE_FILE="${COMPOSE_FILE:-$STAGING_ROOT/docker-compose.staging.yml}"
STAGING_ENV_FILE="${STAGING_ENV_FILE:-/etc/ship-erp/staging.env}"
DB_EXEC="${DB_EXEC-docker compose -f $COMPOSE_FILE --env-file $STAGING_ENV_FILE exec -T db}"
API_EXEC="${API_EXEC-docker compose -f $COMPOSE_FILE --env-file $STAGING_ENV_FILE exec -T api}"
PGUSER_NAME="${POSTGRES_USER:-ship_erp}"
DB_NAME="${POSTGRES_DB:-ship_erp_staging}"
BACKUP_DIR="${BACKUP_DIR:-$STAGING_ROOT/backups/staging}"
KEEP_DAYS="${KEEP_DAYS:-7}"

# Every database name used by these scripts must contain "staging": they must never touch another system.
require_staging_name() {
  case "$1" in
    *staging*) ;;
    *) echo "refused: database name '$1' does not contain 'staging'" >&2; exit 2 ;;
  esac
}
require_staging_name "$DB_NAME"

# word splitting of DB_EXEC is intentional (it is a command prefix)
db() { # shellcheck disable=SC2086
  $DB_EXEC "$@"; }
