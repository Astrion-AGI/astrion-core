#!/usr/bin/env bash
set -euo pipefail

VERSION="2.6.1"
ASSET="sentry-godot-2.6.1%2B0806611.zip"
URL="https://github.com/getsentry/sentry-godot/releases/download/2.6.1/${ASSET}"
EXPECTED_SHA256="13054d7980b72d4a3feb116c6afcc9034a78323b74f4b46b9bd5f578cb81b6a8"
ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
TMP_ZIP="$(mktemp)"
trap 'rm -f "$TMP_ZIP"' EXIT

curl --fail --location --silent --show-error "$URL" --output "$TMP_ZIP"
printf '%s  %s\n' "$EXPECTED_SHA256" "$TMP_ZIP" | sha256sum --check --status
unzip -q -o "$TMP_ZIP" -d "$ROOT"
test -f "$ROOT/addons/sentry/plugin.cfg"
echo "Pinned Sentry Godot SDK ${VERSION} verified and installed."
