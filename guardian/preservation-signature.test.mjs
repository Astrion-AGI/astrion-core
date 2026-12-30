import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, mkdir, readFile, writeFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { createHash, generateKeyPairSync } from "node:crypto";
import { spawnSync } from "node:child_process";

const script = fileURLToPath(new URL("./preservation-signature.mjs", import.meta.url));
function run(args) {
  return spawnSync(process.execPath, [script, ...args], { encoding: "utf8" });
}
function git(cwd, ...args) {
  const result = spawnSync("git", args, { cwd, encoding: "utf8" });
  assert.equal(result.status, 0, result.stderr || result.stdout);
  return result.stdout.trim();
}
test("signs and independently verifies a complete Git preservation package; rejects tampering", async () => {
  const root = await mkdtemp(join(tmpdir(), "astrion-guardian-signature-"));
  try {
    const source = join(root, "source");
    const pkg = join(root, "package");
    await mkdir(source); await mkdir(pkg);
    git(source, "init", "-b", "main");
    git(source, "config", "user.name", "Guardian Test");
    git(source, "config", "user.email", "guardian-test@example.invalid");
    await writeFile(join(source, "README.md"), "synthetic source fixture\n");
    git(source, "add", "README.md");
    git(source, "commit", "-m", "fixture");
    const bundle = join(pkg, "astrion-core.bundle");
    git(source, "bundle", "create", bundle, "--all");
    const refs = git(source, "bundle", "list-heads", bundle) + "\n";
    await writeFile(join(pkg, "refs.txt"), refs);
    const commit = git(source, "rev-parse", "HEAD");
    await writeFile(join(pkg, "metadata.json"), JSON.stringify({
      repository: "Astrion-AGI/astrion-core",
      head_commit: commit,
      ref_count: refs.trim().split(/\r?\n/).length,
      reachable_commit_count: 1
    }));
    await writeFile(join(pkg, "RESTORE.md"), "Synthetic restore fixture.\n");
    const names = ["astrion-core.bundle", "refs.txt", "metadata.json", "RESTORE.md"];
    const sums = [];
    for (const name of names) {
      const bytes = await readFile(join(pkg, name));
      sums.push(createHash("sha256").update(bytes).digest("hex") + "  " + name);
    }
    await writeFile(join(pkg, "SHA256SUMS"), sums.join("\n") + "\n");
    const keys = generateKeyPairSync("ed25519");
    const privatePath = join(root, "offline-private.pem");
    const publicPath = join(root, "pinned-public.pem");
    await writeFile(privatePath, keys.privateKey.export({ type: "pkcs8", format: "pem" }));
    await writeFile(publicPath, keys.publicKey.export({ type: "spki", format: "pem" }));
    const signed = run(["sign", pkg, privatePath, "guardian-test-2026"]);
    assert.equal(signed.status, 0, signed.stderr || signed.stdout);
    const verified = run(["verify", pkg, publicPath, "guardian-test-2026"]);
    assert.equal(verified.status, 0, verified.stderr || verified.stdout);
    const metadataPath = join(pkg, "metadata.json");
    const originalMetadata = await readFile(metadataPath, "utf8");
    const originalSums = await readFile(join(pkg, "SHA256SUMS"), "utf8");
    const alteredMetadata = JSON.parse(originalMetadata);
    alteredMetadata.head_commit = "f".repeat(40);
    await writeFile(metadataPath, JSON.stringify(alteredMetadata));
    const alteredHash = createHash("sha256").update(await readFile(metadataPath)).digest("hex");
    const updatedSums = originalSums.replace(/^[a-f0-9]{64}(?=  metadata\\.json$)/m, alteredHash);
    await writeFile(join(pkg, "SHA256SUMS"), updatedSums);
    const mismatchedHead = run(["sign", pkg, privatePath, "guardian-test-2026"]);
    assert.notEqual(mismatchedHead.status, 0);
    assert.match(mismatchedHead.stderr, /head commit is not present/);
    await writeFile(metadataPath, originalMetadata);
    await writeFile(join(pkg, "SHA256SUMS"), originalSums);
    await writeFile(join(pkg, "RESTORE.md"), "tampered\n");
    const rejected = run(["verify", pkg, publicPath, "guardian-test-2026"]);
    assert.notEqual(rejected.status, 0);
    assert.match(rejected.stderr, /Checksum mismatch/);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});
