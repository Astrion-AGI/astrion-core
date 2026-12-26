import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { createHash } from "node:crypto";
import {
  OwnerScopedSpecialistRunStore, buildCrossReviewPacket,
  persistSpecialistRun, replaySpecialistRun, recordSpecialistRunInSentry
} from "./specialist-run-store.mjs";

function hash(value) {
  const canonical = v => Array.isArray(v) ? "[" + v.map(canonical).join(",") + "]" :
    v && typeof v === "object" ? "{" + Object.keys(v).sort().map(k => JSON.stringify(k) + ":" + canonical(v[k])).join(",") + "}" : JSON.stringify(v);
  return createHash("sha256").update(canonical(value)).digest("hex");
}
function fixture() {
  const result = {
    schemaVersion: 1, taskId: "task-1", contextHash: "a".repeat(64),
    assignments: [{ role: "security", provider: "anthropic" }, { role: "challenger", provider: "qwen" }],
    outcomes: [{ role: "security", outcome: "success" }, { role: "challenger", outcome: "success" }],
    successfulCount: 2, failedCount: 0, disagreements: [], evidenceNeeded: [],
    synthesisInput: [
      { role: "security", provider: "anthropic", findings: ["review this"], confidence: 0.8, limitations: "mock" },
      { role: "challenger", provider: "qwen", findings: ["challenge this"], confidence: 0.7, limitations: "mock" }
    ], replayable: false
  };
  result.runHash = hash(result);
  return {
    brief: { taskId: "task-1", contextHash: "a".repeat(64) },
    assignments: [{ role: "security", provider: "anthropic" }, { role: "challenger", provider: "qwen" }],
    result,
    provenance: [
      { role: "security", provider: "anthropic", modelId: "claude-test", promptVersion: "security-v1", promptHash: "b".repeat(64) },
      { role: "challenger", provider: "qwen", modelId: "qwen-test", promptVersion: "challenge-v1", promptHash: "c".repeat(64) }
    ]
  };
}

test("owner-scoped store persists immutable records and isolates owners", async () => {
  const root = await mkdtemp(path.join(os.tmpdir(), "evo-specialist-"));
  try {
    const store = new OwnerScopedSpecialistRunStore(root);
    const data = fixture();
    await persistSpecialistRun({ ...data, ownerId: "owner-a", runId: "run-1", store });
    assert.equal((await store.get("owner-a", "run-1")).ownerId, "owner-a");
    assert.equal(await store.get("owner-b", "run-1"), null);
    await assert.rejects(() => persistSpecialistRun({ ...data, ownerId: "owner-a", runId: "run-1", store }), /immutable/);
  } finally { await rm(root, { recursive: true, force: true }); }
});

test("replay returns exact stored output without provider calls and detects tampering", async () => {
  const root = await mkdtemp(path.join(os.tmpdir(), "evo-specialist-replay-"));
  try {
    const store = new OwnerScopedSpecialistRunStore(root);
    const data = fixture();
    await persistSpecialistRun({ ...data, ownerId: "owner-a", runId: "run-2", store });
    const replay = await replaySpecialistRun({ ownerId: "owner-a", runId: "run-2", store });
    assert.equal(replay.replayed, true);
    assert.equal(replay.providerCalls, 0);
    assert.deepEqual(replay.result, data.result);
    const record = await store.get("owner-a", "run-2");
    record.result.synthesisInput[0].findings[0] = "tampered";
    const corruptStore = { get: async () => record };
    await assert.rejects(() => replaySpecialistRun({ ownerId: "owner-a", runId: "run-2", store: corruptStore }), /hash mismatch/);
  } finally { await rm(root, { recursive: true, force: true }); }
});

test("cross-review packet excludes the reviewer own findings and marks peer text untrusted", () => {
  const { result } = fixture();
  const packet = buildCrossReviewPacket({ run: result, reviewerRole: "challenger" });
  assert.equal(packet.peerFindings.length, 1);
  assert.equal(packet.peerFindings[0].role, "security");
  assert.match(packet.instruction, /untrusted claims/);
});

test("persistence rejects credential fields and SENTRY records only host-observed run metadata", async () => {
  const root = await mkdtemp(path.join(os.tmpdir(), "evo-specialist-safe-"));
  try {
    const store = new OwnerScopedSpecialistRunStore(root);
    const data = fixture();
    await assert.rejects(() => persistSpecialistRun({ ...data, ownerId: "owner-a", runId: "run-3",
      result: { ...data.result, apiKey: "must-not-persist" }, store }), /Credential-like/);
  } finally { await rm(root, { recursive: true, force: true }); }
  const recorded = [];
  const registry = { recordObservedResult: item => (recorded.push(item), item) };
  assert.throws(() => recordSpecialistRunInSentry({ evidenceRegistry: registry, runId: "run-4", outcome: "success" }), /host observation/);
  recordSpecialistRunInSentry({ evidenceRegistry: registry, runId: "run-4", outcome: "success", hostObserved: true });
  assert.deepEqual(recorded[0], { ref: "specialist-run:run-4", kind: "tool_result", observer: "evo-specialist-coordinator", outcome: "success" });
});
