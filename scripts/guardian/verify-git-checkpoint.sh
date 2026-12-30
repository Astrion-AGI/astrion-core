#!/usr/bin/env bash
set -euo pipefail

BUNDLE="${1:-}"
if [[ -z "$BUNDLE" || ! -f "$BUNDLE" ]]; then
  echo "Usage: $0 /path/to/astrion-core-*.bundle" >&2
  exit 2
fi
MANIFEST="$BUNDLE.manifest.json"
if [[ ! -f "$MANIFEST" ]]; then
  echo "Checkpoint manifest is missing." >&2
  exit 3
fi

EXPECTED="$(node -e 'const m=require(process.argv[1]); if(m.format!=="astrion-git-checkpoint-v1") process.exit(2); process.stdout.write(m.sha256)' "$MANIFEST")"
ACTUAL="$(sha256sum "$BUNDLE" | awk '{print $1}')"
if [[ "$EXPECTED" != "$ACTUAL" ]]; then
  echo "Checkpoint hash mismatch; refusing to trust this bundle." >&2
  exit 4
fi
VERIFY_DIR="$(mktemp -d)"
trap 'rm -rf "$VERIFY_DIR"' EXIT
git init --bare "$VERIFY_DIR/repository.git" >/dev/null
git -C "$VERIFY_DIR/repository.git" bundle verify "$BUNDLE" >/dev/null
echo "Checkpoint integrity verified. This verifies the Git bundle only; it does not prove application builds, database backups, secrets recovery, or a complete system restore."
