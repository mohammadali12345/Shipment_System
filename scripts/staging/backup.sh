#!/usr/bin/env bash
# Nightly backup of the STAGING database: a compressed dump, kept for KEEP_DAYS days (default 7), optionally encrypted
# and copied off the server. Run from cron, for example:  15 2 * * *  /opt/ship-erp/scripts/staging/backup.sh
#
#   BACKUP_PASSPHRASE_FILE  file holding a passphrase: also writes an encrypted copy (.dump.enc) for the offsite step
#   OFFSITE_COMMAND         command run with the file name appended to copy the encrypted copy away, for example
#                           'rclone copyto' needs two arguments, so use a small wrapper script that takes one file
source "$(dirname "${BASH_SOURCE[0]}")/lib.sh"

mkdir -p "$BACKUP_DIR"
STAMP="$(date +%Y%m%d_%H%M%S)"
OUT="$BACKUP_DIR/ship_erp_staging_${STAMP}.dump"
[[ -e "$OUT" ]] && { echo "refusing to overwrite $OUT" >&2; exit 1; }

db pg_dump -U "$PGUSER_NAME" -d "$DB_NAME" -Fc > "$OUT"
[[ -s "$OUT" ]] || { echo "backup is empty, removing it" >&2; rm -f "$OUT"; exit 1; }
# A dump that cannot be listed is not a backup.
db pg_restore --list < "$OUT" > /dev/null
echo "backup written: $OUT ($(du -h "$OUT" | cut -f1))"

if [[ -n "${BACKUP_PASSPHRASE_FILE:-}" ]]; then
  openssl enc -aes-256-cbc -pbkdf2 -salt -pass "file:$BACKUP_PASSPHRASE_FILE" -in "$OUT" -out "$OUT.enc"
  echo "encrypted copy: $OUT.enc"
  if [[ -n "${OFFSITE_COMMAND:-}" ]]; then
    # shellcheck disable=SC2086
    $OFFSITE_COMMAND "$OUT.enc"
    echo "offsite copy done"
  else
    echo "note: OFFSITE_COMMAND is not set, so the encrypted copy stays on this server only" >&2
  fi
fi

# Keep the last KEEP_DAYS days only.
find "$BACKUP_DIR" -name 'ship_erp_staging_*.dump*' -mtime "+$KEEP_DAYS" -print -delete
