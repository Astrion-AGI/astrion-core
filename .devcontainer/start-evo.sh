#!/usr/bin/env bash
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
APP="$ROOT/evo/browser-agent"
PORT="${ASTRION_BROWSER_PORT:-41739}"
LOG="/tmp/astrion-evo.log"
PIDFILE="/tmp/astrion-evo.pid"
HEALTH="http://127.0.0.1:$PORT/health"

cd "$APP"

# Restart the previous E.V.O. process so the latest pulled code is loaded.
EXISTING_PIDS="$(pgrep -f '[n]ode server.mjs' || true)"
if [[ -n "$EXISTING_PIDS" ]]; then
  kill $EXISTING_PIDS 2>/dev/null || true
  for attempt in $(seq 1 10); do
    alive=0
    for pid in $EXISTING_PIDS; do
      if kill -0 "$pid" 2>/dev/null; then alive=1; fi
    done
    [[ "$alive" -eq 0 ]] && break
    sleep 1
  done
fi

if curl --silent --fail "$HEALTH" >/dev/null 2>&1; then
  echo "Port $PORT is still serving another process; refusing to start a second E.V.O. instance." >&2
  exit 1
fi

# Repair missing dependencies or Chromium in an existing Codespace without asking the user.
if ! node --input-type=module -e "import { chromium } from 'playwright'; import { existsSync } from 'node:fs'; process.exit(existsSync(chromium.executablePath()) ? 0 : 1)" 2>/dev/null; then
  if ! node -e "import('playwright').then(() => process.exit(0)).catch(() => process.exit(1))"; then
    npm install --no-audit --no-fund
  fi
  npx playwright install --with-deps chromium
fi

nohup env ASTRION_BROWSER_REMOTE=1 ASTRION_BROWSER_PORT="$PORT" npm start >"$LOG" 2>&1 </dev/null &
echo "$!" > "$PIDFILE"

for attempt in $(seq 1 45); do
  if curl --silent --fail "$HEALTH" >/dev/null 2>&1; then
    echo "ASTRION E.V.O. is healthy on port $PORT."
    exit 0
  fi
  if ! kill -0 "$(cat "$PIDFILE")" 2>/dev/null; then
    break
  fi
  sleep 1
done

echo "ASTRION E.V.O. failed to become healthy. Startup log follows:" >&2
cat "$LOG" >&2 || true
exit 1
