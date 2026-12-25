import test from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readEngineeringTaskSnapshots } from "./engineering-source-reader.mjs";

const owner = "owner-uuid";
const baseSha = "a".repeat(40);

function fixture(overrides = {}) {
  const task = {
    schemaVersion: 1,
    taskId: "task-source-read-001",
    objective: "Read source for a bounded engineering proposal.",
    requestedBy: owner,
    repository: "Astrion-AGI/astrion-core",
    baseRef: "feat/astrion-racing-foundation",
    baseSha,
    state: "planning",
    revision: 4,
    createdAt: "2026-12-25T00:00:00.000Z",
    updatedAt: "2026-12-25T00:00:00.000Z",
    plan: [],
    approvals: [],
    result: null,
    error: null,
    events: [{ revision: 4, from: "inspecting", to: "planning", actor: "owner", message: "Planning.", at: "2026-12-25T00:00:00.000Z" }],
    ...overrides
  };
  const saves = [];
  const store = {
    async get() { return { snapshot: task, requested_by: owner, revision: task.revision }; },
    async save(next, expectedRevision) {
      assert.equal(expectedRevision, task.revision);
      saves.push(next);
      return { snapshot: next, revision: next.revision };
    }
  };
  return { task, store, saves };
}

test("returns source snapshots and exact Git blob hashes from the pinned base commit", async () => {
  const { store } = fixture();
  const source = "export const answer = 42;\n";
  const result = await readEngineeringTaskSnapshots({
    payload: { taskId: "task-source-read-001", paths: ["evo/code-agent/example.mjs"] },
    requestedBy: owner,
    store,
    resolveBaseSha: async ref => {
      assert.equal(ref, "feat/astrion-racing-foundation");
      return baseSha;
    },
    readBlob: async input => {
      assert.deepEqual(input, { baseSha, path: "evo/code-agent/example.mjs" });
      return source;
    }
  });
  const expectedSha = createHash("sha1")
    .update("blob " + Buffer.byteLength(source, "utf8") + "\0")
    .update(source)
    .digest("hex");
  assert.equal(result.baseSha, baseSha);
  assert.equal(result.files[0].content, source);
  assert.equal(result.files[0].sha, expectedSha);
});

test("rejects source reads from a different owner before repository access", async () => {
  const { store } = fixture();
  let repositoryCalls = 0;
  await assert.rejects(readEngineeringTaskSnapshots({
    payload: { taskId: "task-source-read-001", paths: ["evo/index.html"] },
    requestedBy: "another-owner",
    store,
    resolveBaseSha: async () => { repositoryCalls++; return baseSha; },
    readBlob: async () => { repositoryCalls++; return ""; }
  }), /not found for this owner/);
  assert.equal(repositoryCalls, 0);
});

test("rejects unsafe paths before reading source", async () => {
  const { store } = fixture();
  let reads = 0;
  await assert.rejects(readEngineeringTaskSnapshots({
    payload: { taskId: "task-source-read-001", paths: ["../.env"] },
    requestedBy: owner,
    store,
    resolveBaseSha: async () => baseSha,
    readBlob: async () => { reads++; return ""; }
  }), /read allowlist/);
  assert.equal(reads, 0);
});

test("blocks and persists a task when its base ref moves after registration", async () => {
  const { store, saves } = fixture();
  let reads = 0;
  await assert.rejects(readEngineeringTaskSnapshots({
    payload: { taskId: "task-source-read-001", paths: ["evo/index.html"] },
    requestedBy: owner,
    store,
    resolveBaseSha: async () => "b".repeat(40),
    readBlob: async () => { reads++; return ""; }
  }), /base ref has moved/);
  assert.equal(reads, 0);
  assert.equal(saves.length, 1);
  assert.equal(saves[0].state, "blocked");
  assert.equal(saves[0].revision, 5);
});

test("rejects task states that are not permitted to inspect source", async () => {
  const { task, store } = fixture({ state: "awaiting_approval" });
  let reads = 0;
  await assert.rejects(readEngineeringTaskSnapshots({
    payload: { taskId: task.taskId, paths: ["evo/index.html"] },
    requestedBy: owner,
    store,
    resolveBaseSha: async () => { reads++; return baseSha; },
    readBlob: async () => { reads++; return ""; }
  }), /only while an engineering task is being inspected/);
  assert.equal(reads, 0);
});

test("rejects source files above the 200 KB bound", async () => {
  const { store } = fixture();
  await assert.rejects(readEngineeringTaskSnapshots({
    payload: { taskId: "task-source-read-001", paths: ["evo/index.html"] },
    requestedBy: owner,
    store,
    resolveBaseSha: async () => baseSha,
    readBlob: async () => "x".repeat(200_001)
  }), /200 KB read limit/);
});
