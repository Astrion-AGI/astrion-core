#!/usr/bin/env bash
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
APP="$ROOT/evo/browser-agent"
PORT="${ASTRION_BROWSER_PORT:-41739}"
LOG="/tmp/astrion-evo.log"
PIDFILE="/tmp/astrion-evo.pid"
HEALTH="http://127.0.0.1:$PORT/health"

health_is_evo() {
  local response
  response="$(curl --silent --fail --max-time 2 "$HEALTH" 2>/dev/null)" || return 1
  [[ "$response" == *'"service":"ASTRION E.V.O. Browser Agent"'* && "$response" == *'"status":"online"'* ]]
}

# Codespaces may run both postStartCommand and postAttachCommand.
# Reuse only the expected E.V.O. service, not any unrelated process on this port.
if health_is_evo; then
  echo "ASTRION E.V.O. is already healthy on port $PORT."
  exit 0
fi

cd "$APP"

# Clean up only the E.V.O. server recorded by this startup script.
# Never kill unrelated Node processes in a shared Codespace.
if [[ -f "$PIDFILE" ]]; then
  EXISTING_PID="$(cat "$PIDFILE" 2>/dev/null || true)"
  if [[ "$EXISTING_PID" =~ ^[0-9]+$ ]] && kill -0 "$EXISTING_PID" 2>/dev/null; then
    EXISTING_CMD="$(tr '\0' ' ' < "/proc/$EXISTING_PID/cmdline" 2>/dev/null || true)"
    if [[ "$EXISTING_CMD" == *"$APP/server.mjs"* ]]; then
      kill "$EXISTING_PID" 2>/dev/null || true
      for attempt in $(seq 1 10); do
        kill -0 "$EXISTING_PID" 2>/dev/null || break
        sleep 1
      done
    fi
  fi
  rm -f "$PIDFILE"
fi

# Repair missing dependencies or Chromium in an existing Codespace.
if ! node --input-type=module -e "import { chromium } from 'playwright'; import { existsSync } from 'node:fs'; process.exit(existsSync(chromium.executablePath()) ? 0 : 1)" 2>/dev/null; then
  if ! node -e "import('playwright').then(() => process.exit(0)).catch(() => process.exit(1))"; then
    npm install --no-audit --no-fund
  fi
  npx playwright install --with-deps chromium
fi

# Launch Node directly so the recorded PID is the actual server process.
nohup env ASTRION_BROWSER_REMOTE=1 ASTRION_BROWSER_PORT="$PORT" node server.mjs >"$LOG" 2>&1 </dev/null &
SERVER_PID=$!
echo "$SERVER_PID" > "$PIDFILE"

for attempt in $(seq 1 45); do
  if health_is_evo; then
    echo "ASTRION E.V.O. is healthy on port $PORT (PID $SERVER_PID)."
    exit 0
  fi
  if ! kill -0 "$SERVER_PID" 2>/dev/null; then
    break
  fi
  sleep 1
done

echo "ASTRION E.V.O. failed to become healthy. Safe runtime diagnostics:" >&2
echo "Port: $PORT | PID: $SERVER_PID | Codespaces: ${CODESPACES:-unset}" >&2
echo "Codespace name present: ${CODESPACE_NAME:+yes}" >&2
echo "Forwarding domain present: ${GITHUB_CODESPACES_PORT_FORWARDING_DOMAIN:+yes}" >&2
if kill -0 "$SERVER_PID" 2>/dev/null; then
  echo "Server process: alive" >&2
else
  echo "Server process: exited" >&2
fi
echo "Port listener:" >&2
ss -ltnp "sport = :$PORT" >&2 || true
echo "Last 100 startup log lines:" >&2
tail -n 100 "$LOG" >&2 || true
exit 1
