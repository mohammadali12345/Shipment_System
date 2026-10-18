#!/usr/bin/env bash
# Nightly data checks on the staging database (read only): double postings, balances on the wrong side, cashboxes below
# zero, missing ledger entries and so on. A failure sends an alert. Cron example:  30 2 * * *  .../nightly-checks.sh
source "$(dirname "${BASH_SOURCE[0]}")/lib.sh"
set +e
# shellcheck disable=SC2086
out="$($API_EXEC npm run data-checks 2>&1)"
status=$?
echo "$out"
if [[ $status -ne 0 ]] || grep -qE '^(PROBLEM|FAIL|ERROR)' <<<"$out"; then
  msg="STAGING data checks FAILED at $(date -u +%FT%TZ)"
  echo "$msg" >&2
  if [[ -n "${ALERT_COMMAND:-}" ]]; then { echo "$msg"; echo "$out" | head -40; } | eval "$ALERT_COMMAND"; fi
  exit 1
fi
