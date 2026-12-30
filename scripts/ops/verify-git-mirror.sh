#!/usr/bin/env bash
# Verify that a Git remote contains every local branch and tag at the same object ID.
# This script never pushes, deletes, or rewrites remote refs.
set -euo pipefail

: "${MIRROR_REMOTE:?Set MIRROR_REMOTE to the independent Git repository URL}"
command -v git >/dev/null
tmp="$(mktemp)"
trap 'rm -f "$tmp"' EXIT

git ls-remote "$MIRROR_REMOTE" > "$tmp"
checked=0
while read -r expected ref; do
  actual="$(awk -v wanted="$ref" '$2 == wanted {print $1; exit}' "$tmp")"
  if [[ "$actual" != "$expected" ]]; then
    printf 'MISMATCH %s canonical=%s mirror=%s\n' "$ref" "$expected" "${actual:-missing}" >&2
    exit 1
  fi
  checked=$((checked + 1))
done < <(git for-each-ref --format='%(objectname) %(refname)' refs/heads refs/tags)

printf 'Verified %s local branch/tag refs on %s\n' "$checked" "$MIRROR_REMOTE"
