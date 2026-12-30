import test from "node:test";
import assert from "node:assert/strict";
import { verifyCaptureEvidencePackage, CAPTURE_SHARE_LIMITS } from "./share-evidence.mjs";

function namedBlob(bytes, name, type) {
  const blob = new Blob([bytes], { type });
  Object.defineProperty(blob, "name", { value: name });
  return blob;
}
function jpeg(seed) {
  const bytes = new Uint8Array(160);
  bytes.fill(seed);
  bytes[0] = 0xff; bytes[1] = 0xd8;
  bytes[158] = 0xff; bytes[159] = 0xd9;
  return bytes;
}
async function fixture() {
  const bytes = [jpeg(11), jpeg(22)];
  const records = [];
  for (let index = 0; index < bytes.length; index++) {
    const blob = new Blob([bytes[index]], { type: "image/jpeg" });
    const digest = await crypto.subtle.digest("SHA-256", bytes[index]);
    const hash = [...new Uint8Array(digest)].map(value => value.toString(16).padStart(2, "0")).join("");
    records.push({
      fileName: "frame_" + (index + 1) + ".jpg",
      timestampKind: "capture_offset",
      captureOffsetMs: 1000 + index * 1500,
      capturedAtUtc: "2026-12-30T12:00:0" + (index + 1) + ".000Z",
      width: 640, height: 360, byteSize: bytes[index].length, sha256: hash
    });
  }
  const manifest = {
    schemaVersion: 1, timestampKind: "capture_offset", sourcePlayerTimeVerified: false,
    captureDurationMs: 4000, frames: records
  };
  const manifestBlob = namedBlob(JSON.stringify(manifest), "manifest.json", "application/json");
  return {
    files: [
      namedBlob(bytes[0], "frame_1.jpg", "image/jpeg"),
      namedBlob(bytes[1], "frame_2.jpg", "image/jpeg"),
      manifestBlob
    ],
    manifest
  };
}

test("verifies Android JPEG bytes, ordered capture offsets and SHA-256 manifest", async () => {
  const { files } = await fixture();
  const result = await verifyCaptureEvidencePackage(files);
  assert.equal(result.valid, true);
  assert.equal(result.frames.length, 2);
  assert.equal(result.manifest.sourcePlayerTimeVerified, false);
  assert.equal(CAPTURE_SHARE_LIMITS.uploadsAutomatically, false);
});

test("rejects tampered frame bytes even when the original manifest is retained", async () => {
  const { files } = await fixture();
  const tampered = new Uint8Array(await files[0].arrayBuffer());
  tampered[12] ^= 0xff;
  const result = await verifyCaptureEvidencePackage([
    namedBlob(tampered, "frame_1.jpg", "image/jpeg"), files[1], files[2]
  ]);
  assert.equal(result.valid, false);
  assert.ok(result.errors.some(error => error.includes("SHA-256 mismatch")));
});

test("rejects non-UTC or malformed capture receipt timestamps", async () => {
  const { files, manifest } = await fixture();
  const forged = { ...manifest, frames: manifest.frames.map((record, index) => index === 0 ? { ...record, capturedAtUtc: "2026-12-30T12:00:01+01:00" } : record) };
  const result = await verifyCaptureEvidencePackage([files[0], files[1], namedBlob(JSON.stringify(forged), "manifest.json", "application/json")]);
  assert.equal(result.valid, false);
  assert.ok(result.errors.some(error => error.includes("Frame metadata is invalid")));
});

test("rejects a manifest that falsely claims verified player timestamps", async () => {
  const { files, manifest } = await fixture();
  const forged = { ...manifest, sourcePlayerTimeVerified: true };
  const result = await verifyCaptureEvidencePackage([files[0], files[1], namedBlob(JSON.stringify(forged), "manifest.json", "application/json")]);
  assert.equal(result.valid, false);
  assert.ok(result.errors.some(error => error.includes("source-time declaration")));
});

test("rejects duplicate frame hashes and non-increasing capture offsets", async () => {
  const { files, manifest } = await fixture();
  const duplicateHash = { ...manifest, frames: [manifest.frames[0], { ...manifest.frames[1], sha256: manifest.frames[0].sha256 }] };
  const duplicate = await verifyCaptureEvidencePackage([files[0], files[1], namedBlob(JSON.stringify(duplicateHash), "manifest.json", "application/json")]);
  assert.equal(duplicate.valid, false);
  const unordered = { ...manifest, frames: [manifest.frames[0], { ...manifest.frames[1], captureOffsetMs: 500 }] };
  const order = await verifyCaptureEvidencePackage([files[0], files[1], namedBlob(JSON.stringify(unordered), "manifest.json", "application/json")]);
  assert.equal(order.valid, false);
});

test("rejects unexpected files, missing frames and oversized manifests", async () => {
  const { files } = await fixture();
  assert.equal((await verifyCaptureEvidencePackage([files[0], files[2], namedBlob("extra", "notes.txt", "text/plain")])).valid, false);
  assert.equal((await verifyCaptureEvidencePackage([files[2]])).valid, false);
  const huge = namedBlob("x".repeat(CAPTURE_SHARE_LIMITS.maxManifestBytes + 1), "manifest.json", "application/json");
  assert.equal((await verifyCaptureEvidencePackage([files[0], huge])).valid, false);
});
