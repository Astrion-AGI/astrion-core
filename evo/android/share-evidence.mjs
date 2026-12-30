const FRAME_NAME = /^frame_[1-6]\.jpg$/;
const SHA256 = /^[a-f0-9]{64}$/i;
const MAX_FRAMES = 6;
const MAX_FRAME_BYTES = 150_000;
const MAX_MANIFEST_BYTES = 16_000;
const MAX_CAPTURE_MS = 18_000;

function fail(errors, message) { errors.push(message); }

async function sha256(blob) {
  if (!globalThis.crypto?.subtle) throw new Error("Web Crypto is unavailable; provenance cannot be verified.");
  const digest = await globalThis.crypto.subtle.digest("SHA-256", await blob.arrayBuffer());
  return [...new Uint8Array(digest)].map(value => value.toString(16).padStart(2, "0")).join("");
}

/**
 * Verify an Android MediaProjection share package locally before it can be
 * considered for any later authenticated upload. This function never uploads.
 */
export async function verifyCaptureEvidencePackage(files) {
  const errors = [];
  if (!Array.isArray(files) || files.length < 2 || files.length > MAX_FRAMES + 1) {
    return { valid: false, errors: ["Package must contain one manifest and one to six JPEG frames."], frames: [], manifest: null };
  }
  const byName = new Map();
  for (const file of files) {
    if (!file || typeof file.name !== "string" || !Number.isInteger(file.size) || typeof file.arrayBuffer !== "function") {
      fail(errors, "Every shared item must be a named file.");
      continue;
    }
    if (byName.has(file.name)) fail(errors, "Duplicate file names are not allowed.");
    byName.set(file.name, file);
  }
  const manifestFile = byName.get("manifest.json");
  const frameFiles = files.filter(file => FRAME_NAME.test(file?.name || ""));
  if (!manifestFile) fail(errors, "manifest.json is missing.");
  if (frameFiles.length < 1 || frameFiles.length > MAX_FRAMES) fail(errors, "One to six frame JPEGs are required.");
  if (byName.size !== frameFiles.length + (manifestFile ? 1 : 0)) fail(errors, "Unexpected files are present.");
  if (frameFiles.some(file => file.size < 128 || file.size > MAX_FRAME_BYTES || (file.type && file.type !== "image/jpeg"))) {
    fail(errors, "A frame is outside the JPEG type or size limit.");
  }
  if (manifestFile && (manifestFile.size < 2 || manifestFile.size > MAX_MANIFEST_BYTES ||
      (manifestFile.type && manifestFile.type !== "application/json"))) {
    fail(errors, "The manifest is outside the JSON type or size limit.");
  }
  if (errors.length) return { valid: false, errors, frames: [], manifest: null };

  let manifest;
  try { manifest = JSON.parse(await manifestFile.text()); }
  catch { return { valid: false, errors: ["manifest.json is not valid JSON."], frames: [], manifest: null }; }

  if (manifest?.schemaVersion !== 1 || manifest.timestampKind !== "capture_offset" ||
      manifest.sourcePlayerTimeVerified !== false ||
      !Number.isInteger(manifest.captureDurationMs) || manifest.captureDurationMs < 0 ||
      manifest.captureDurationMs > MAX_CAPTURE_MS || !Array.isArray(manifest.frames) ||
      manifest.frames.length !== frameFiles.length) {
    fail(errors, "The manifest schema or unverified source-time declaration is invalid.");
  }
  const records = Array.isArray(manifest?.frames) ? manifest.frames : [];
  const seenNames = new Set();
  const seenHashes = new Set();
  let previousOffset = -1;
  const verifiedFrames = [];
  for (const record of records) {
    if (!record || typeof record.fileName !== "string" || !FRAME_NAME.test(record.fileName) ||
        seenNames.has(record.fileName)) {
      fail(errors, "The manifest contains an invalid or duplicate frame name.");
      continue;
    }
    seenNames.add(record.fileName);
    const file = byName.get(record.fileName);
    if (!file) { fail(errors, "A manifest frame is missing: " + record.fileName); continue; }
    if (record.timestampKind !== "capture_offset" ||
        !Number.isSafeInteger(record.captureOffsetMs) || record.captureOffsetMs <= previousOffset ||
        record.captureOffsetMs > Number(manifest.captureDurationMs) ||
        typeof record.capturedAtUtc !== "string" || !/^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(?:\\.\\d{1,9})?Z$/.test(record.capturedAtUtc) || !Number.isFinite(Date.parse(record.capturedAtUtc)) ||
        !Number.isInteger(record.width) || record.width < 16 || record.width > 720 ||
        !Number.isInteger(record.height) || record.height < 16 || record.height > 720 ||
        record.byteSize !== file.size || !SHA256.test(record.sha256 || "")) {
      fail(errors, "Frame metadata is invalid: " + record.fileName);
      continue;
    }
    previousOffset = record.captureOffsetMs;
    const bytes = new Uint8Array(await file.arrayBuffer());
    if (bytes.length < 128 || bytes[0] !== 0xff || bytes[1] !== 0xd8 ||
        bytes[bytes.length - 2] !== 0xff || bytes[bytes.length - 1] !== 0xd9) {
      fail(errors, "Frame is not a complete JPEG: " + record.fileName);
      continue;
    }
    const actualHash = await sha256(file);
    if (actualHash.toLowerCase() !== record.sha256.toLowerCase()) {
      fail(errors, "Frame SHA-256 mismatch: " + record.fileName);
      continue;
    }
    if (seenHashes.has(actualHash)) {
      fail(errors, "Duplicate frame content is not allowed.");
      continue;
    }
    seenHashes.add(actualHash);
    verifiedFrames.push({ file, record });
  }
  if (seenNames.size !== frameFiles.length) fail(errors, "The manifest does not describe every supplied frame.");
  return { valid: errors.length === 0 && verifiedFrames.length === frameFiles.length, errors, frames: verifiedFrames, manifest };
}

export const CAPTURE_SHARE_LIMITS = Object.freeze({
  maxFrames: MAX_FRAMES,
  maxFrameBytes: MAX_FRAME_BYTES,
  maxManifestBytes: MAX_MANIFEST_BYTES,
  maxCaptureDurationMs: MAX_CAPTURE_MS,
  uploadsAutomatically: false
});
