#!/usr/bin/env bash
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT"

if [[ -f .env ]]; then
  set -a
  # shellcheck disable=SC1091
  source .env
  set +a
fi

if [[ -z "${DATABASE_URL:-}" ]]; then
  echo "error: DATABASE_URL is not set (define it in .env or the environment)" >&2
  exit 1
fi

if ! command -v pg_dump >/dev/null 2>&1; then
  echo "error: pg_dump not found on PATH" >&2
  exit 1
fi

mkdir -p backups
STAMP="$(date +%Y%m%d_%H%M%S)"
OUT="backups/ship_erp_${STAMP}.dump"

if [[ -e "$OUT" ]]; then
  echo "error: backup file already exists: $OUT (refusing to overwrite)" >&2
  exit 1
fi

pg_dump "$DATABASE_URL" -Fc -f "$OUT"
echo "created backup: $OUT"
