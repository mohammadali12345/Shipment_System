#!/usr/bin/env bash
# snap.sh save NAME | restore NAME — copies the acceptance DB to/from a template (same isolated 5437 cluster only).
set -euo pipefail
PG="/c/Program Files/PostgreSQL/15/bin"; DB=ship_erp_acceptance_test; T="ship_erp_acc_snap_${2}_test"
q() { "$PG/psql" -h 127.0.0.1 -p 5437 -U postgres -d postgres -qAtc "$1" >/dev/null; }
kill() { q "select pg_terminate_backend(pid) from pg_stat_activity where datname='$1' and pid<>pg_backend_pid()"; }
if [ "$1" = save ]; then kill $DB; q "drop database if exists $T"; q "create database $T template $DB"; cp ../evidence/state.json ../evidence/state-snap-$2.json; cp ../evidence/journal.ndjson ../evidence/journal-snap-$2.ndjson
else kill $DB; q "drop database $DB"; q "create database $DB template $T"; cp ../evidence/state-snap-$2.json ../evidence/state.json; cp ../evidence/journal-snap-$2.ndjson ../evidence/journal.ndjson; rm -f ../evidence/results-04*.json ../evidence/results-05*.json; fi
echo "$1 $2 ok"
