#!/usr/bin/env bash
set -euo pipefail
REPO_DIR="${1:-$HOME/astrion-core}"
EXPECTED_COMMIT="${ASTRION_EXPECTED_COMMIT:-}"
if [[ ! -d "$REPO_DIR/.git" ]]; then echo "Repository not found: $REPO_DIR" >&2; exit 2; fi
command -v git >/dev/null || { echo "git is required." >&2; exit 2; }
cd "$REPO_DIR"
REMOTE_URL="$(git remote get-url codeberg 2>/dev/null || true)"
[[ "$REMOTE_URL" == "https://codeberg.org/Astrion/astrion-core.git" ]] || { echo "Expected read-only Codeberg remote 'codeberg'; found: ${REMOTE_URL:-<missing>}." >&2; exit 3; }
git fsck --full --strict
MAIN_SHA="$(git rev-parse refs/remotes/codeberg/main)"
HEAD_SHA="$(git rev-parse HEAD)"
[[ "$HEAD_SHA" == "$MAIN_SHA" ]] || { echo "HEAD differs from Codeberg main: $HEAD_SHA != $MAIN_SHA" >&2; exit 4; }
[[ -z "$EXPECTED_COMMIT" || "$HEAD_SHA" == "$EXPECTED_COMMIT" ]] || { echo "Expected commit mismatch: $EXPECTED_COMMIT != $HEAD_SHA" >&2; exit 5; }
[[ -z "$(git status --porcelain --untracked-files=normal)" ]] || { echo "Working tree is not clean; inspect before continuing." >&2; exit 6; }
printf 'ASTRION_CLOUD_SHELL_RECOVERY=PASS\nREPOSITORY=Astrion-AGI/astrion-core\nMIRROR=%s\nCOMMIT=%s\nTAGS=%s\nGIT_FSCK=PASS\nWORKTREE=CLEAN\n' "$REMOTE_URL" "$HEAD_SHA" "$(git tag --list | wc -l | tr -d ' ')"
echo "NOTE=Read-only source check only; not a full workspace, agent, build, or data restore."
