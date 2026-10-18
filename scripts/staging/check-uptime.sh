#!/usr/bin/env bash
# Local watchdog (a second line behind the external uptime monitor). Run every 5 minutes from cron:
#   */5 * * * *  STAGING_URL=https://staging.example.com ALERT_COMMAND='mail -s "STAGING problem" you@example.com' /opt/ship-erp/scripts/staging/check-uptime.sh
# Checks the page answers, the database answers (/ready) and the disk is not nearly full.
#   ALERT_COMMAND  command that receives the message on standard input (mail, a webhook script, ...)
#   DISK_LIMIT     percent used that raises an alert (default 85)
set -uo pipefail
URL="${STAGING_URL:?set STAGING_URL, for example https://staging.example.com}"
DISK_LIMIT="${DISK_LIMIT:-85}"
problems=()

code="$(curl -s -o /dev/null -m 15 -w '%{http_code}' "$URL/ready" || true)"
[[ "$code" == "200" ]] || problems+=("$URL/ready answered '$code' (expected 200: the API or the database is down)")

used="$(df -P "${DISK_PATH:-/}" | awk 'NR==2 {for (i = 1; i <= NF; i++) if ($i ~ /^[0-9]+%$/) { gsub("%", "", $i); print $i; exit }}')"
[[ -n "$used" && "$used" -lt "$DISK_LIMIT" ]] || problems+=("disk is ${used:-unknown}% full (limit $DISK_LIMIT%)")

if (( ${#problems[@]} )); then
  msg="STAGING problem at $(date -u +%FT%TZ): ${problems[*]}"
  echo "$msg" >&2
  if [[ -n "${ALERT_COMMAND:-}" ]]; then printf '%s\n' "$msg" | eval "$ALERT_COMMAND"; fi
  exit 1
fi
echo "ok"
