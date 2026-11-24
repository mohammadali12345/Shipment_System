#!/usr/bin/env bash
# Recreates the disposable acceptance database from scratch (migrations + development seed). Refuses any other target.
set -euo pipefail
PG="/c/Program Files/PostgreSQL/15/bin"
DB=ship_erp_acceptance_test
URL="postgresql://postgres@127.0.0.1:5437/$DB?schema=public"
case "$URL" in *127.0.0.1:5437/ship_erp_acceptance_test*) ;; *) echo "Refusing"; exit 1;; esac
"$PG/psql" -h 127.0.0.1 -p 5437 -U postgres -d postgres -qc "select pg_terminate_backend(pid) from pg_stat_activity where datname='$DB' and pid<>pg_backend_pid()" >/dev/null
"$PG/psql" -h 127.0.0.1 -p 5437 -U postgres -d postgres -qc "drop database if exists $DB" -c "create database $DB"
cd "$(dirname "$0")/../../.."
DATABASE_URL="$URL" npx prisma migrate deploy >/dev/null
DATABASE_URL="$URL" APP_ENV=development npx tsx prisma/seed.ts | tail -1
rm -f docs/acceptance-audit/evidence/journal.ndjson docs/acceptance-audit/evidence/state.json docs/acceptance-audit/evidence/results-*.json
