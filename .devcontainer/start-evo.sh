#!/usr/bin/env bash
set -euo pipefail

# Load the owner-only E.V.O. runtime configuration provisioned by the hosted
# controller. Values are never printed; the file is outside the repository.
EVO_ENV_FILE="${ASTRION_EVO_ENV_FILE:-$HOME/.config/astrion/evo.env}"
if [[ -f "$EVO_ENV_FILE" ]]; then
  if [[ ! -O "$EVO_ENV_FILE" ]]; then
    echo "E.V.O. runtime configuration is not owned by the Codespace user; refusing to load it." >&2
    exit 1
  fi
  chmod 600 "$EVO_ENV_FILE"
  set -a
  # This file is written by the trusted hosted controller using shell-escaped values.
  source "$EVO_ENV_FILE"
  set +a
fi

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
APP="$ROOT/evo/browser-agent"
PORT="${ASTRION_BROWSER_PORT:-41739}"
LOG="/tmp/astrion-evo.log"
PIDFILE="/tmp/astrion-evo.pid"
HEALTH="http://127.0.0.1:$PORT/health"
WORKER_PIDFILE="/tmp/astrion-evo-control-worker.pid"

launch_control_worker() {
  cd "$APP"
  if [[ -z "${ASTRION_SUPABASE_URL:-}" || ( -z "${ASTRION_SUPABASE_BACKEND_KEY:-}" && -z "${ASTRION_SUPABASE_SERVICE_ROLE_KEY:-}" ) ]]; then
    echo "E.V.O. browser is available locally; remote command bridge is disabled until its two Codespaces secrets are configured."
    return 0
  fi
  local supervisor_pidfile="/tmp/astrion-evo-control-supervisor.pid"
  if [[ -f "$supervisor_pidfile" ]]; then
    local supervisor_pid supervisor_cmd supervisor_cwd
    supervisor_pid="$(cat "$supervisor_pidfile" 2>/dev/null || true)"
    if [[ "$supervisor_pid" =~ ^[0-9]+$ ]] && kill -0 "$supervisor_pid" 2>/dev/null; then
      supervisor_cmd="$(tr '\0' ' ' < "/proc/$supervisor_pid/cmdline" 2>/dev/null || true)"
      supervisor_cwd="$(readlink "/proc/$supervisor_pid/cwd" 2>/dev/null || true)"
      if [[ "$supervisor_cmd" == *"worker-supervisor.mjs"* && "$supervisor_cwd" == "$APP" ]]; then
        kill -TERM "$supervisor_pid" 2>/dev/null || true
        for attempt in $(seq 1 15); do
          kill -0 "$supervisor_pid" 2>/dev/null || break
          sleep 1
        done
        if kill -0 "$supervisor_pid" 2>/dev/null; then
          echo "E.V.O. command worker supervisor did not stop; refusing to launch a duplicate." >&2
          return 1
        fi
        echo "Stopped verified E.V.O. command worker supervisor (PID $supervisor_pid) for code refresh."
      else
        echo "Supervisor PID file points to an unverified live process; refusing to signal it or launch a duplicate." >&2
        return 1
      fi
    fi
    rm -f "$supervisor_pidfile"
  fi
  if [[ -f "$WORKER_PIDFILE" ]]; then
    local worker_pid worker_cmd worker_cwd
    worker_pid="$(cat "$WORKER_PIDFILE" 2>/dev/null || true)"
    if [[ "$worker_pid" =~ ^[0-9]+$ ]] && kill -0 "$worker_pid" 2>/dev/null; then
      worker_cmd="$(tr '\0' ' ' < "/proc/$worker_pid/cmdline" 2>/dev/null || true)"
      worker_cwd="$(readlink "/proc/$worker_pid/cwd" 2>/dev/null || true)"
      if [[ "$worker_cmd" == *"control-worker.mjs"* && "$worker_cwd" == "$APP" ]]; then
        kill -TERM "$worker_pid" 2>/dev/null || true
        for attempt in $(seq 1 10); do
          kill -0 "$worker_pid" 2>/dev/null || break
          sleep 1
        done
        if kill -0 "$worker_pid" 2>/dev/null; then
          echo "E.V.O. control worker did not stop; refusing to launch a duplicate." >&2
          return 1
        fi
      else
        echo "Worker PID file points to an unverified live process; refusing to signal it or launch a duplicate." >&2
        return 1
      fi
    fi
    rm -f "$WORKER_PIDFILE"
  fi
  nohup node worker-supervisor.mjs >>"$LOG" 2>&1 </dev/null 9>&- &
  echo "E.V.O. remote command supervisor launched (PID $!)."
}

# Codespaces may invoke postStartCommand and postAttachCommand close together.
# Serialize startup so only one script can launch/recover the browser and worker.
LOCKFILE="/tmp/astrion-evo-start.lock"
if ! command -v flock >/dev/null 2>&1; then
  echo "E.V.O. startup requires flock; refusing to start without duplicate-start protection." >&2
  exit 1
fi
exec 9>"$LOCKFILE"
if ! flock -w 60 9; then
  echo "Timed out waiting for another E.V.O. startup check to finish." >&2
  exit 1
fi

# Refresh only a clean main checkout. Never overwrite or stash user changes.
if ! git -C "$ROOT" rev-parse --is-inside-work-tree >/dev/null 2>&1; then
  echo "E.V.O. startup cannot verify the repository checkout." >&2
  exit 1
fi
BRANCH="$(git -C "$ROOT" branch --show-current)"
if [[ "$BRANCH" != "main" ]]; then
  echo "E.V.O. startup expected branch main; found '$BRANCH'. Refusing automatic update." >&2
  exit 1
fi
if [[ -n "$(git -C "$ROOT" status --porcelain --untracked-files=normal)" ]]; then
  echo "E.V.O. startup found local changes; preserving them and refusing to run potentially stale code." >&2
  exit 1
fi
git -C "$ROOT" fetch --quiet origin main
git -C "$ROOT" merge --ff-only --quiet origin/main
echo "E.V.O. checkout synchronized to origin/main at $(git -C "$ROOT" rev-parse --short HEAD)."

health_is_evo() {
  local response
  response="$(curl --silent --fail --max-time 2 "$HEALTH" 2>/dev/null)" || return 1
  [[ "$response" == *'"service":"ASTRION E.V.O. Browser Agent"'* && "$response" == *'"status":"online"'* ]]
}

# Codespaces may run both postStartCommand and postAttachCommand.
# Reuse only the expected E.V.O. service, not any unrelated process on this port.
if health_is_evo; then
  echo "ASTRION E.V.O. is already healthy on port $PORT."
  launch_control_worker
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
nohup env -u ASTRION_SUPABASE_BACKEND_KEY -u ASTRION_SUPABASE_SERVICE_ROLE_KEY ASTRION_BROWSER_REMOTE=1 ASTRION_BROWSER_PORT="$PORT" node server.mjs >"$LOG" 2>&1 </dev/null 9>&- &
SERVER_PID=$!
echo "$SERVER_PID" > "$PIDFILE"

for attempt in $(seq 1 45); do
  if health_is_evo; then
    echo "ASTRION E.V.O. is healthy on port $PORT (PID $SERVER_PID)."
    launch_control_worker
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
