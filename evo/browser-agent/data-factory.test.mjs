import test from "node:test";
import assert from "node:assert/strict";
import { createEvidenceRecord, verifyEvidenceRecord, deduplicateEvidenceRecords, createEvidenceRepository } from "./data-factory.mjs";

function record(recordId, content, collectedAt = "2026-12-30T10:00:00.000Z") {
  return createEvidenceRecord({
    recordId, sourceUrl: "https://example.org/research", sourceTitle: "Research source",
    content, collectedAt, collectorId: "astrion-data-factory",
    license: "CC-BY-4.0", metadata: { topic: "simulation" }
  });
}

test("creates verifiable normalized evidence with stable content and record hashes", () => {
  const a = record("evidence-record-001", "alpha  \r\nbeta  \n");
  const b = record("evidence-record-002", "alpha\nbeta");
  assert.equal(a.content, "alpha\nbeta");
  assert.equal(a.contentSha256, b.contentSha256);
  assert.equal(verifyEvidenceRecord(a), true);
  const reordered = Object.fromEntries(Object.entries(a).reverse());
  reordered.metadata = Object.fromEntries(Object.entries(a.metadata).reverse());
  assert.equal(verifyEvidenceRecord(reordered), true, "JSONB key ordering must not invalidate evidence hashes");
  assert.equal(verifyEvidenceRecord({ ...a, content: "tampered" }), false);
});

test("deduplicates by content while retaining the earliest verified evidence record", () => {
  const later = record("evidence-record-003", "same evidence", "2026-12-30T12:00:00.000Z");
  const earlier = record("evidence-record-004", "same evidence", "2026-12-30T09:00:00.000Z");
  const unique = record("evidence-record-005", "different evidence");
  const result = deduplicateEvidenceRecords([later, earlier, unique]);
  assert.equal(result.length, 2);
  assert.ok(result.some(item => item.recordId === earlier.recordId));
  assert.ok(!result.some(item => item.recordId === later.recordId));
});

test("rejects unsafe URLs, malformed evidence and tampered batch inputs", () => {
  assert.throws(() => createEvidenceRecord({ recordId: "evidence-record-006", sourceUrl: "http://example.org", sourceTitle: "x", content: "x" }), /public HTTPS/);
  assert.throws(() => createEvidenceRecord({ recordId: "evidence-record-008", sourceUrl: "https://127.0.0.1/admin", sourceTitle: "x", content: "x" }), /public HTTPS/);
  assert.throws(() => createEvidenceRecord({ recordId: "evidence-record-009", sourceUrl: "https://example.org", sourceTitle: "x", content: "x", metadata: { payload: "x".repeat(9000) } }), /bounded size/);
  assert.throws(() => createEvidenceRecord({ recordId: "bad", sourceUrl: "https://example.org", sourceTitle: "x", content: "x" }), /stable ID/);
  assert.throws(() => deduplicateEvidenceRecords([{ ...record("evidence-record-007", "safe"), content: "changed" }]), /invalid integrity/);
});

test("persists evidence through an adapter and verifies every read-back", async () => {
  const rows = new Map();
  const repository = createEvidenceRepository({
    ownerId: "founder-owner",
    store: {
      async get(id, ownerId) { assert.equal(ownerId, "founder-owner"); return rows.get(id) || null; },
      async put(item, ownerId) {
        assert.equal(ownerId, "founder-owner");
        if (rows.has(item.recordId)) throw new Error("duplicate immutable record");
        rows.set(item.recordId, structuredClone(item));
      },
      async list({ limit, ownerId }) { assert.equal(ownerId, "founder-owner"); return [...rows.values()].slice(0, limit); }
    }
  });
  const item = record("evidence-record-010", "persisted source");
  assert.equal((await repository.put(item)).status, "stored");
  assert.equal((await repository.put(item)).status, "existing");
  assert.equal((await repository.get(item.recordId)).recordSha256, item.recordSha256);
  assert.equal((await repository.list({ limit: 10 })).length, 1);
  await assert.rejects(repository.put({ ...item, content: "changed" }), /invalid integrity/);
  rows.set(item.recordId, { ...item, content: "tampered" });
  await assert.rejects(repository.get(item.recordId), /integrity verification/);
});
