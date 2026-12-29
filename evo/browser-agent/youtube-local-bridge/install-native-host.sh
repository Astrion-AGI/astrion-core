#!/usr/bin/env bash
set -euo pipefail
if [[ $# -ne 1 || ! "$1" =~ ^[a-p]{32}$ ]]; then echo "Usage: $0 <32-character Chrome extension ID>" >&2; exit 2; fi
ROOT="$(cd "$(dirname "$0")" && pwd)"
NODE="$(command -v node)"
HOST_ID="com.astrion.evo.youtube_bridge"
HOST_DIR="$HOME/.astrion/native-hosts"
mkdir -p "$HOST_DIR"
cp "$ROOT/native-host.mjs" "$HOST_DIR/native-host.mjs"
chmod 700 "$HOST_DIR/native-host.mjs"
cat > "$HOST_DIR/$HOST_ID.json" <<EOF
{
  "name": "$HOST_ID",
  "description": "ASTRION E.V.O. local YouTube read-only bridge",
  "path": "$NODE",
  "type": "stdio",
  "args": ["$HOST_DIR/native-host.mjs"],
  "allowed_origins": ["chrome-extension://$1/"]
}
EOF
chmod 600 "$HOST_DIR/$HOST_ID.json"
if [[ "$(uname -s)" == "Darwin" ]]; then DEST="$HOME/Library/Application Support/Google/Chrome/NativeMessagingHosts"; else DEST="$HOME/.config/google-chrome/NativeMessagingHosts"; fi
mkdir -p "$DEST"
ln -sf "$HOST_DIR/$HOST_ID.json" "$DEST/$HOST_ID.json"
echo "Installed $HOST_ID for extension $1. Restart Chrome."
echo "E.V.O. must be running locally on 127.0.0.1:${ASTRION_BROWSER_PORT:-41739}."
