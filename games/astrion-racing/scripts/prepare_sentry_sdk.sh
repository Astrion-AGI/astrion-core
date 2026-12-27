#!/usr/bin/env bash
set -euo pipefail

VERSION="2.6.1"
ASSET="sentry-godot-2.6.1%2B0806611.zip"
URL="https://github.com/getsentry/sentry-godot/releases/download/2.6.1/${ASSET}"
EXPECTED_SHA256="13054d7980b72d4a3feb116c6afcc9034a78323b74f4b46b9bd5f578cb81b6a8"
ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
TMP_ZIP="$(mktemp)"
TMP_DIR="$(mktemp -d)"
trap 'rm -f "$TMP_ZIP"; rm -rf "$TMP_DIR"' EXIT

curl --fail --location --silent --show-error "$URL" --output "$TMP_ZIP"
ACTUAL_SHA256="$(sha256sum "$TMP_ZIP" | cut -d ' ' -f 1)"
echo "Sentry SDK archive SHA-256: $ACTUAL_SHA256"
if [[ "$ACTUAL_SHA256" != "$EXPECTED_SHA256" ]]; then
  echo "::error::Sentry SDK archive checksum mismatch."
  exit 1
fi

echo "Inspecting Sentry SDK archive layout:"
unzip -Z1 "$TMP_ZIP" | sed -n '1,35p'
unzip -q "$TMP_ZIP" -d "$TMP_DIR"
PLUGIN_CFG="$(find "$TMP_DIR" -type f -path '*/addons/sentry/plugin.cfg' -print -quit)"
if [[ -z "$PLUGIN_CFG" ]]; then
  echo "::error::The pinned Sentry archive does not contain addons/sentry/plugin.cfg."
  find "$TMP_DIR" -maxdepth 4 -type f | sed -n '1,50p'
  exit 1
fi

SOURCE_DIR="${PLUGIN_CFG%/plugin.cfg}"
mkdir -p "$ROOT/addons"
rm -rf "$ROOT/addons/sentry"
cp -a "$SOURCE_DIR" "$ROOT/addons/sentry"
test -f "$ROOT/addons/sentry/plugin.cfg"
echo "Pinned Sentry Godot SDK ${VERSION} verified and installed."
