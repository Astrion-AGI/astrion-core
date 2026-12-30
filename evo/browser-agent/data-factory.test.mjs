import test from "node:test";
import assert from "node:assert/strict";
import { createEvidenceRecord, verifyEvidenceRecord, deduplicateEvidenceRecords } from "./data-factory.mjs";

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
