#!/usr/bin/env bash
set -euo pipefail

DESTINATION="${1:-}"
if [[ -z "$DESTINATION" ]]; then
  echo "Usage: $0 /absolute/path/on-independent-storage" >&2
  exit 2
fi
if [[ "$DESTINATION" != /* ]]; then
  echo "Checkpoint destination must be an absolute path on storage outside this repository." >&2
  exit 2
fi

ROOT="$(git rev-parse --show-toplevel)"
ROOT_REAL="$(cd "$ROOT" && pwd -P)"
DEST_LEXICAL="$(node -e 'process.stdout.write(require("node:path").resolve(process.argv[1]))' "$DESTINATION")"
case "$DEST_LEXICAL/" in
  "$ROOT_REAL/"*)
    echo "Refusing to store a checkpoint inside the repository itself." >&2
    exit 2
    ;;
esac

# Resolve symlinks in the nearest existing ancestor before creating anything.
# This prevents an external-looking symlink from creating backup files inside
# the repository before the later real-path check can reject it.
DEST_PRE_REAL="$(node -e '
const fs = require("node:fs");
const path = require("node:path");
let candidate = path.resolve(process.argv[1]);
const suffix = [];
while (!fs.existsSync(candidate)) {
  const parent = path.dirname(candidate);
  if (parent === candidate) throw new Error("Could not resolve checkpoint destination.");
  suffix.unshift(path.basename(candidate));
  candidate = parent;
}
process.stdout.write(path.resolve(fs.realpathSync(candidate), ...suffix));
' "$DESTINATION")"
case "$DEST_PRE_REAL/" in
  "$ROOT_REAL/"*)
    echo "Refusing to create a checkpoint through a symlink into the repository." >&2
    exit 2
    ;;
esac

if [[ -n "$(git -C "$ROOT" status --porcelain --untracked-files=normal)" ]]; then
  echo "Refusing checkpoint: working tree has uncommitted or untracked changes. Preserve/review them first." >&2
  exit 3
fi

mkdir -p "$DESTINATION"
DEST_REAL="$(cd "$DESTINATION" && pwd -P)"
case "$DEST_REAL/" in
  "$ROOT_REAL/"*)
    echo "Refusing to store a checkpoint inside the repository itself (including symlinked paths)." >&2
    exit 2
    ;;
esac

COMMIT="$(git -C "$ROOT" rev-parse HEAD)"
SHORT="${COMMIT:0:12}"
STAMP="$(date -u +%Y%m%dT%H%M%SZ)"
BUNDLE="$DEST_REAL/astrion-core-$STAMP-$SHORT.bundle"
MANIFEST="$BUNDLE.manifest.json"

git -C "$ROOT" bundle create "$BUNDLE" --all
git -C "$ROOT" bundle verify "$BUNDLE" >/dev/null
HASH="$(sha256sum "$BUNDLE" | awk '{print $1}')"
BRANCH="$(git -C "$ROOT" branch --show-current)"
BUNDLE_HEADS="$(git -C "$ROOT" bundle list-heads "$BUNDLE")"

node - "$MANIFEST" "$BUNDLE" "$HASH" "$COMMIT" "$BRANCH" "$STAMP" "$BUNDLE_HEADS" <<'NODE'
const fs = require("node:fs");
const [manifest, bundle, sha256, commit, branch, createdAt, heads] = process.argv.slice(2);
const record = {
  format: "astrion-git-checkpoint-v1",
  createdAt,
  repository: "Astrion-AGI/astrion-core",
  branch,
  commit,
  bundleFile: require("node:path").basename(bundle),
  sha256,
  refs: heads.split("\n").filter(Boolean).map(line => {
    const [oid, ref] = line.trim().split(/\s+/, 2);
    return { oid, ref };
  }),
  includesWorkingTreeChanges: false,
  restoreVerificationRequired: true
};
fs.writeFileSync(manifest, JSON.stringify(record, null, 2) + "\n", { flag: "wx", mode: 0o600 });
NODE

chmod 600 "$BUNDLE" "$MANIFEST"
echo "Verified Git checkpoint created:"
echo "$BUNDLE"
echo "$MANIFEST"
echo "Commit: $COMMIT"
echo "SHA-256: $HASH"
echo "Copy both files to a second, independently controlled storage provider; then run verify-git-checkpoint.sh there."
