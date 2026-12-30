import { parsePublicHttpsUrl } from "./remote-policy.mjs";
import { createHash } from "node:crypto";

const ID = /^[a-z0-9][a-z0-9-]{7,63}$/;
const HASH = /^[a-f0-9]{64}$/;

function canonicalJson(value) {
  if (Array.isArray(value)) return "[" + value.map(canonicalJson).join(",") + "]";
  if (value && typeof value === "object") {
    return "{" + Object.keys(value).sort().map(key => JSON.stringify(key) + ":" + canonicalJson(value[key])).join(",") + "}";
  }
  return JSON.stringify(value);
}
function digest(value) {
  return createHash("sha256").update(canonicalJson(value), "utf8").digest("hex");
}

export function createEvidenceRecord({
  recordId, sourceUrl, sourceTitle, content, collectedAt = new Date().toISOString(),
  collectorId, contentType = "text/plain", license = "unknown", metadata = {}
} = {}) {
  if (!ID.test(recordId || "")) throw new Error("Data Factory record requires a stable ID.");
  let url;
  try { url = parsePublicHttpsUrl(sourceUrl); } catch { throw new Error("Data Factory accepts public HTTPS sources only."); }
  if (typeof sourceTitle !== "string" || !sourceTitle.trim() || sourceTitle.length > 300) throw new Error("Data Factory source title is invalid.");
  if (typeof content !== "string" || !content.trim() || content.length > 50_000) throw new Error("Data Factory evidence content is invalid or exceeds its size limit.");
  if (!metadata || typeof metadata !== "object" || Array.isArray(metadata) ||
      ![Object.prototype, null].includes(Object.getPrototypeOf(metadata)) || Object.keys(metadata).length > 20) {
    throw new Error("Data Factory metadata is invalid.");
  }
  let metadataJson;
  try { metadataJson = JSON.stringify(metadata); } catch { throw new Error("Data Factory metadata must be JSON-safe."); }
  if (typeof metadataJson !== "string" || metadataJson.length > 8000) throw new Error("Data Factory metadata exceeds its bounded size.");
  const timestamp = new Date(collectedAt);
  if (!Number.isFinite(timestamp.getTime())) throw new Error("Data Factory collection timestamp is invalid.");
  const normalized = content.replace(/\r\n?/g, "\n").replace(/[\t ]+$/gm, "").trim();
  const evidence = {
    schemaVersion: 1,
    recordId,
    sourceUrl: url.toString(),
    sourceTitle: sourceTitle.trim(),
    collectedAt: timestamp.toISOString(),
    collectorId: String(collectorId || "unknown").slice(0, 128),
    contentType: String(contentType || "text/plain").slice(0, 100),
    license: String(license || "unknown").slice(0, 120),
    metadata: structuredClone(metadata),
    content: normalized,
    contentSha256: createHash("sha256").update(normalized, "utf8").digest("hex")
  };
  return Object.freeze({ ...evidence, recordSha256: digest(evidence) });
}

export function verifyEvidenceRecord(record) {
  if (!record || record.schemaVersion !== 1 || !ID.test(record.recordId || "") ||
      !HASH.test(record.contentSha256 || "") || !HASH.test(record.recordSha256 || "") ||
      typeof record.content !== "string" || !record.content.trim()) return false;
  const contentHash = createHash("sha256").update(record.content, "utf8").digest("hex");
  if (contentHash !== record.contentSha256) return false;
  const { recordSha256, ...payload } = record;
  return digest(payload) === recordSha256;
}

export function deduplicateEvidenceRecords(records = []) {
  if (!Array.isArray(records) || records.length > 5000) throw new Error("Data Factory record batch exceeds its bounded limit.");
  const byContent = new Map();
  for (const record of records) {
    if (!verifyEvidenceRecord(record)) throw new Error("Data Factory refuses evidence with invalid integrity.");
    const existing = byContent.get(record.contentSha256);
    if (!existing) byContent.set(record.contentSha256, record);
    else if (new Date(record.collectedAt) < new Date(existing.collectedAt)) byContent.set(record.contentSha256, record);
  }
  return [...byContent.values()].sort((a, b) => a.recordId.localeCompare(b.recordId));
}

export function createEvidenceRepository({ store, ownerId } = {}) {
  if (!store || typeof store.get !== "function" || typeof store.put !== "function" || typeof store.list !== "function") {
    throw new Error("Data Factory requires a persistent evidence-store adapter with get, put and list.");
  }
  if (typeof ownerId !== "string" || !ownerId.trim() || ownerId.length > 128) {
    throw new Error("Data Factory repository owner is required.");
  }
  const owner = ownerId.trim();
  // The store adapter must scope every operation to this owner and use immutable create-only writes.
  return Object.freeze({
    async put(record) {
      if (!verifyEvidenceRecord(record)) throw new Error("Data Factory refuses to persist evidence with invalid integrity.");
      const existing = await store.get(record.recordId, owner);
      if (existing) {
        if (!verifyEvidenceRecord(existing) || existing.recordSha256 !== record.recordSha256) {
          throw new Error("Data Factory evidence IDs are immutable and cannot be rebound to different content.");
        }
        return { status: "existing", record: existing };
      }
      await store.put(record, owner);
      const persisted = await store.get(record.recordId, owner);
      if (!verifyEvidenceRecord(persisted) || persisted.recordSha256 !== record.recordSha256) {
        throw new Error("Data Factory persistence verification failed after write.");
      }
      return { status: "stored", record: persisted };
    },
    async get(recordId) {
      if (!ID.test(recordId || "")) throw new Error("Data Factory evidence ID is invalid.");
      const record = await store.get(recordId, owner);
      if (record && !verifyEvidenceRecord(record)) throw new Error("Stored Data Factory evidence failed integrity verification.");
      return record || null;
    },
    async list({ limit = 100 } = {}) {
      if (!Number.isInteger(limit) || limit < 1 || limit > 500) throw new Error("Data Factory evidence list limit is invalid.");
      const records = await store.list({ limit, ownerId: owner });
      if (!Array.isArray(records) || records.length > limit || records.some(record => !verifyEvidenceRecord(record))) {
        throw new Error("Stored Data Factory evidence list failed integrity verification.");
      }
      return deduplicateEvidenceRecords(records);
    }
  });
}
