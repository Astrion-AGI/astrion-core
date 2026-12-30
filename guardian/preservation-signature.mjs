#!/usr/bin/env node
import { createHash, sign, verify, createPrivateKey, createPublicKey } from "node:crypto";
import { readFile, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { spawnSync } from "node:child_process";

const [mode, directoryArg, keyPath, keyIdArg] = process.argv.slice(2);
const directory = resolve(directoryArg || ".");
const required = new Set(["astrion-core.bundle", "refs.txt", "metadata.json", "RESTORE.md"]);
function fail(message) { process.stderr.write(message + "\n"); process.exit(1); }
async function readChecksums() {
  const text = await readFile(join(directory, "SHA256SUMS"), "utf8");
  const entries = [];
  for (const line of text.split(/\r?\n/).filter(Boolean)) {
    const match = /^([a-f0-9]{64})  ([A-Za-z0-9._-]+)$/.exec(line);
    if (!match) fail("SHA256SUMS contains an invalid or unsafe entry.");
    entries.push({ expected: match[1], name: match[2] });
  }
  if (entries.length < required.size || [...required].some(name => !entries.some(entry => entry.name === name))) {
    fail("The preservation package is missing a required source-recovery file.");
  }
  for (const entry of entries) {
    const bytes = await readFile(join(directory, entry.name));
    const actual = createHash("sha256").update(bytes).digest("hex");
    if (actual !== entry.expected) fail("Checksum mismatch: " + entry.name);
  }
  return Buffer.from(text, "utf8");
}
async function validatePackage() {
  const checksums = await readChecksums();
  const metadata = JSON.parse(await readFile(join(directory, "metadata.json"), "utf8"));
  if (metadata.repository !== "Astrion-AGI/astrion-core" ||
      !/^[a-f0-9]{40}$/.test(metadata.head_commit || "") ||
      !Number.isInteger(metadata.ref_count) || metadata.ref_count < 1 ||
      !Number.isInteger(metadata.reachable_commit_count) || metadata.reachable_commit_count < 1) {
    fail("Preservation metadata is invalid or does not identify the canonical repository.");
  }
  const refs = (await readFile(join(directory, "refs.txt"), "utf8")).trim().split(/\r?\n/).filter(Boolean);
  if (refs.length !== metadata.ref_count || refs.some(line => !/^[a-f0-9]{40}\s+(?:refs\/[A-Za-z0-9._/-]+|HEAD)$/.test(line))) {
    fail("The Git ref inventory does not match the signed metadata.");
  }
  const bundlePath = join(directory, "astrion-core.bundle");
  const git = spawnSync("git", ["bundle", "verify", bundlePath], { encoding: "utf8" });
  if (git.status !== 0) fail("Git bundle verification failed: " + String(git.stderr || git.stdout).slice(0, 800));
  const listed = spawnSync("git", ["bundle", "list-heads", bundlePath], { encoding: "utf8" });
  if (listed.status !== 0) fail("Could not read the Git bundle ref inventory.");
  const bundleRefs = listed.stdout.trim().split(/\\r?\\n/).filter(Boolean);
  const parseRef = line => {
    const match = /^([a-f0-9]{40})\\s+(?:refs\\/[A-Za-z0-9._/-]+|HEAD)$/.exec(line);
    return match ? match[1] + " " + line.trim().split(/\\s+/).at(-1) : null;
  };
  const expectedRefs = refs.map(parseRef);
  const actualRefs = bundleRefs.map(parseRef);
  if (expectedRefs.some(value => value === null) || actualRefs.some(value => value === null) ||
      expectedRefs.length !== actualRefs.length ||
      expectedRefs.slice().sort().some((value, index) => value !== actualRefs.slice().sort()[index])) {
    fail("The Git bundle refs do not exactly match the independently inventoried refs.txt.");
  }
  if (!bundleRefs.some(line => line.startsWith(metadata.head_commit + " "))) {
    fail("The metadata head commit is not present in the Git bundle ref inventory.");
  }
  return checksums;
}
if (mode === "sign") {
  if (!keyPath || !keyIdArg || !/^[A-Za-z0-9._-]{1,64}$/.test(keyIdArg)) fail("Usage: sign <package-dir> <offline-ed25519-private-key.pem> <signer-key-id>");
  const checksums = await validatePackage();
  const privateKey = createPrivateKey(await readFile(resolve(keyPath)));
  if (privateKey.asymmetricKeyType !== "ed25519") fail("The signing key must be Ed25519.");
  const signature = sign(null, checksums, privateKey).toString("base64");
  await writeFile(join(directory, "SHA256SUMS.sig"), signature + "\n", { mode: 0o600, flag: "wx" });
  await writeFile(join(directory, "SIGNER.txt"), keyIdArg + "\n", { mode: 0o600, flag: "wx" });
  process.stdout.write("Package checksums verified and detached Ed25519 signature created.\n");
} else if (mode === "verify") {
  if (!keyPath || !keyIdArg) fail("Usage: verify <package-dir> <pinned-ed25519-public-key.pem> <expected-signer-key-id>");
  const checksums = await validatePackage();
  const signer = (await readFile(join(directory, "SIGNER.txt"), "utf8")).trim();
  if (signer !== keyIdArg) fail("Signer key ID does not match the independently pinned expected identity.");
  const publicKey = createPublicKey(await readFile(resolve(keyPath)));
  if (publicKey.asymmetricKeyType !== "ed25519") fail("The verification key must be Ed25519.");
  const signature = Buffer.from((await readFile(join(directory, "SHA256SUMS.sig"), "utf8")).trim(), "base64");
  if (!verify(null, checksums, publicKey, signature)) fail("Detached signature verification failed.");
  process.stdout.write("Signature, package checksums, metadata, refs and Git bundle verified.\n");
} else {
  fail("Usage: node guardian/preservation-signature.mjs <sign|verify> <package-dir> <key.pem> <key-id>");
}
