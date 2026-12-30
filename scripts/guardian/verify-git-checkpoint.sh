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

VERIFY_DIR="$(mktemp -d)"
trap 'rm -rf "$VERIFY_DIR"' EXIT
git init --bare "$VERIFY_DIR/repository.git" >/dev/null
git -C "$VERIFY_DIR/repository.git" bundle verify "$BUNDLE" >/dev/null

ACTUAL="$(sha256sum "$BUNDLE" | awk '{print $1}')"
BUNDLE_REFS="$(git -C "$VERIFY_DIR/repository.git" bundle list-heads "$BUNDLE")"
node - "$MANIFEST" "$BUNDLE" "$ACTUAL" "$BUNDLE_REFS" <<'NODE'
const fs = require("node:fs");
const path = require("node:path");
const [manifestPath, bundlePath, actualHash, bundleRefsText] = process.argv.slice(2);
function fail(message) { process.stderr.write(message + "\n"); process.exit(1); }
let manifest;
try { manifest = JSON.parse(fs.readFileSync(manifestPath, "utf8")); }
catch { fail("Checkpoint manifest is not valid JSON."); }
if (manifest.format !== "astrion-git-checkpoint-v1" ||
    manifest.repository !== "Astrion-AGI/astrion-core" ||
    !/^[a-f0-9]{40}$/.test(manifest.commit || "") ||
    !/^[a-f0-9]{64}$/.test(manifest.sha256 || "") ||
    manifest.sha256 !== actualHash ||
    manifest.bundleFile !== path.basename(bundlePath) ||
    typeof manifest.branch !== "string" ||
    !/^\d{8}T\d{6}Z$/.test(manifest.createdAt || "") ||
    manifest.includesWorkingTreeChanges !== false ||
    manifest.restoreVerificationRequired !== true ||
    !Array.isArray(manifest.refs) || manifest.refs.length < 1) {
  fail("Checkpoint manifest schema, repository identity, bundle name or SHA-256 is invalid.");
}
const safeRef = ref => ref === "HEAD" || /^refs\/(?:heads|tags|remotes)\/[A-Za-z0-9._/-]+$/.test(ref);
const expected = manifest.refs.map(item => {
  if (!item || !/^[a-f0-9]{40}$/.test(item.oid || "") || !safeRef(item.ref || "")) {
    fail("Checkpoint manifest contains an invalid ref record.");
  }
  return item.oid + " " + item.ref;
}).sort();
const actual = bundleRefsText.split(/\r?\n/).filter(Boolean).map(line => {
  const match = /^([a-f0-9]{40})\s+(HEAD|refs\/(?:heads|tags|remotes)\/[A-Za-z0-9._/-]+)$/.exec(line.trim());
  if (!match) fail("Git bundle contains an invalid ref record.");
  return match[1] + " " + match[2];
}).sort();
if (expected.length !== actual.length || expected.some((value, index) => value !== actual[index])) {
  fail("Checkpoint manifest refs do not exactly match the Git bundle ref inventory.");
}
if (!manifest.refs.some(item => item.oid === manifest.commit)) {
  fail("Checkpoint manifest head commit is absent from the Git bundle ref inventory.");
}
process.stdout.write("Checkpoint manifest, repository, checksum, refs and Git bundle verified.\n");
NODE

echo "Git checkpoint integrity verified. This still does not prove application builds, database backups, secrets recovery, or a complete system restore."
