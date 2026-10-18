#!/usr/bin/env bash
# Stop listeners on API + Vite ports, then start one backend and one frontend.
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"

kill_port() {
  local port="$1"
  if command -v netstat >/dev/null 2>&1; then
    # Kill every listener on the port (avoids EADDRINUSE from orphan tsx watch).
    netstat -ano 2>/dev/null | grep ":${port} " | grep LISTENING | awk '{print $NF}' | sort -u | while read -r pid; do
      if [[ -n "$pid" && "$pid" != "0" ]]; then
        taskkill //PID "$pid" //F 2>/dev/null || kill "$pid" 2>/dev/null || true
      fi
    done
    sleep 1
  fi
}

echo "Stopping processes on 3001 and 5173…"
kill_port 3001
kill_port 5173
sleep 1

echo "Starting backend (single instance)…"
(cd "$ROOT/server" && npm run dev) &
sleep 4
if netstat -ano 2>/dev/null | grep ":3001 " | grep -q LISTENING; then
  echo "Backend already listening on 3001 — skip second backend start."
else
  echo "Backend did not bind; check server logs."
fi
if netstat -ano 2>/dev/null | grep ":5173 " | grep -q LISTENING; then
  echo "Frontend already on 5173."
else
  echo "Starting frontend…"
  (cd "$ROOT" && npm run dev) &
  sleep 2
fi

curl -sf "http://127.0.0.1:3001/health" >/dev/null && echo "API OK" || echo "API not ready yet"
curl -sf -o /dev/null "http://127.0.0.1:5173/" && echo "Frontend OK" || echo "Frontend not ready yet"
