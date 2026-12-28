#!/usr/bin/env bash
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
ASSET_DIR="$ROOT/assets/vehicles"
ASSET="$ASSET_DIR/spectral_gt_rs_game_ready.glb"
SOURCE_URL="https://raw.githubusercontent.com/JaronKBragg7337/spectral-gt-rs/34499c501908818a2b08e589a7aecf963343cee7/spectral_gt_rs_game_ready.glb"
EXPECTED_GIT_BLOB_SHA="f5b814848453a6c75a48f5047fdadaa7bdc78969"
EXPECTED_SIZE=4688844

mkdir -p "$ASSET_DIR"
curl --fail --location --retry 4 --retry-delay 2 --connect-timeout 20 "$SOURCE_URL" --output "$ASSET"
actual_size="$(wc -c < "$ASSET" | tr -d ' ')"
actual_blob_sha="$(git hash-object "$ASSET")"

if [[ "$actual_size" != "$EXPECTED_SIZE" ]]; then
  echo "Spectral GT RS size mismatch: expected $EXPECTED_SIZE, got $actual_size" >&2
  exit 1
fi
if [[ "$actual_blob_sha" != "$EXPECTED_GIT_BLOB_SHA" ]]; then
  echo "Spectral GT RS Git blob SHA mismatch: expected $EXPECTED_GIT_BLOB_SHA, got $actual_blob_sha" >&2
  exit 1
fi

(cd "$ROOT" && sha256sum "assets/vehicles/spectral_gt_rs_game_ready.glb" > "assets/vehicles/spectral_gt_rs_game_ready.glb.sha256")
echo "Verified pinned CC0 Spectral GT RS GLB ($actual_size bytes; Git blob $actual_blob_sha)."
