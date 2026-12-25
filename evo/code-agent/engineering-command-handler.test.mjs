import test from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import {
  createEngineeringTask, transitionEngineeringTask, attachEngineeringPlan,
  attachEngineeringProposal
} from "./engineering-orchestrator.mjs";
import { createEngineeringTaskCommandHandler } from "./engineering-command-handler.mjs";
import { REQUIRED_ASTRION_CI_JOBS } from "./ci-evidence.mjs";

const owner = "00000000-0000-4000-8000-000000000001";
const taskId = "task-handler-0001";
const baseSha = "1".repeat(40);
const baseTreeSha = "2".repeat(40);
const treeSha = "3".repeat(40);
const commitSha = "4".repeat(40);
const fileContent = "export const value = 1;\n";
const fileSha = createHash("sha1")
  .update("blob " + Buffer.byteLength(fileContent, "utf8") + "\0")
  .update(fileContent, "utf8").digest("hex");
const proposal = {
  objective: "Update the isolated command-handler fixture.",
  files: [{
    path: "evo/handler-fixture.mjs",
    operation: "update",
    expectedSha: fileSha,
    content: "export const value = 2;\n"
  }]
};

function clone(value) { return JSON.parse(JSON.stringify(value)); }

function awaitingApprovalTask() {
  let task = createEngineeringTask({
    taskId, objective: proposal.objective, requestedBy: owner,
    repository: "Astrion-AGI/astrion-core", baseRef: "main"
  });
  task = transitionEngineeringTask(task, { to: "inspecting", actor: "worker", message: "Inspect." });
  task = transitionEngineeringTask(task, { to: "planning", actor: "worker", message: "Plan." });
  task = attachEngineeringPlan(task, [
    { id: "inspect", kind: "inspect", description: "Inspect the target files." },
    { id: "implement", kind: "code_generate", description: "Prepare a bounded proposal." },
    { id: "test", kind: "test", description: "Verify the task branch." },
    { id: "review", kind: "review", description: "Prepare owner review." }
  ], { actor: "worker" });
  task = attachEngineeringProposal(task, proposal, { actor: "worker" });
  return transitionEngineeringTask(task, {
    to: "awaiting_approval", actor: "worker", message: "Exact proposal awaits owner approval."
  });
}

function createStore(initial, { failSaveAt = 0 } = {}) {
  let snapshot = clone(initial);
  let revision = snapshot.revision;
  let saveCalls = 0;
  return {
    get saveCalls() { return saveCalls; },
    current() { return clone(snapshot); },
    async create(task) {
      snapshot = clone(task);
      revision = task.revision;
      return { snapshot: clone(snapshot), revision };
    },
    async get(id) {
      if (id !== taskId) return null;
      return { snapshot: clone(snapshot), revision, requested_by: snapshot.requestedBy };
    },
    async save(next, expectedRevision) {
      saveCalls += 1;
      if (failSaveAt && saveCalls === failSaveAt) throw new Error("simulated durable-store interruption");
      if (expectedRevision !== revision || next.revision !== revision + 1) {
        throw new Error("simulated optimistic revision conflict");
      }
      snapshot = clone(next);
      revision = next.revision;
      return { snapshot: clone(snapshot), revision };
    }
  };
}

function createAdapterState() {
  const state = { branchExists: false, branchCommitSha: commitSha, treeWrites: 0, commitWrites: 0, branchCalls: 0 };
  const adapter = {
    async resolveRef(_repository, ref) {
      if (ref === "main") return { sha: baseSha, treeSha: baseTreeSha };
      if (ref === "evo/task-" + taskId && state.branchExists) {
        return { sha: state.branchCommitSha, treeSha };
      }
      throw Object.assign(new Error("ref not found"), { status: 404 });
    },
    async readFile() { return { sha: fileSha, content: fileContent }; },
    async createTree() { state.treeWrites += 1; return { sha: treeSha }; },
    async createCommit() { state.commitWrites += 1; return { sha: commitSha }; },
    async createBranch(_repository, branch, sha) {
      state.branchCalls += 1;
      if (state.branchExists) throw Object.assign(new Error("reference already exists"), { status: 422 });
      state.branchExists = true;
      state.branchCommitSha = sha;
      return { branch, sha };
    }
  };
  return { state, adapter };
}

function successfulRun() {
  return {
    id: 654321, name: "ASTRION quality checks", event: "push",
    status: "completed", conclusion: "success", head_sha: commitSha
  };
}
function successfulJobs() {
  return REQUIRED_ASTRION_CI_JOBS.map((name, index) => ({
    id: index + 1, name, status: "completed", conclusion: "success"
  }));
}

function handlerFor({ store, adapter, ciReaderFactory, enqueueCalls = [] }) {
  return createEngineeringTaskCommandHandler({
    store,
    getGitHubToken: () => "test-github-token",
    adapterFactory: () => adapter,
    ciReaderFactory: ciReaderFactory || (() => ({
      async findLatestQualityRun() { return { runId: 654321, status: "completed", conclusion: "success" }; },
      async fetchEvidence() { return { run: successfulRun(), jobs: successfulJobs() }; }
    })),
    enqueueFinalization: async id => { enqueueCalls.push(id); return "finalize-command-id"; }
  });
}

test("executes an exact owner-approved proposal and automatically queues CI finalization", async () => {
  const store = createStore(awaitingApprovalTask());
  const { state, adapter } = createAdapterState();
  const enqueued = [];
  const handle = handlerFor({ store, adapter, enqueueCalls: enqueued });
  const result = await handle("engineering-task-approve", {
    taskId, taskHash: store.current().proposalHash
  }, owner);

  assert.equal(result.task.state, "testing");
  assert.equal(result.execution.commitSha, commitSha);
  assert.equal(result.finalizationCommandId, "finalize-command-id");
  assert.deepEqual(enqueued, [taskId]);
  assert.equal(state.branchExists, true);
  assert.equal(store.current().result.commitSha, commitSha);
});

test("recovers a branch created before a failed checkpoint save without creating a second branch", async () => {
  const store = createStore(awaitingApprovalTask(), { failSaveAt: 2 });
  const { state, adapter } = createAdapterState();
  const enqueued = [];
  const handle = handlerFor({ store, adapter, enqueueCalls: enqueued });
  const taskHash = store.current().proposalHash;

  await assert.rejects(handle("engineering-task-approve", { taskId, taskHash }, owner), /simulated durable-store interruption/);
  assert.equal(store.current().state, "awaiting_approval");
  assert.equal(state.branchExists, true);

  const recovered = await handle("engineering-task-approve", { taskId, taskHash }, owner);
  assert.equal(recovered.task.state, "testing");
  assert.equal(recovered.execution.commitSha, commitSha);
  assert.equal(state.branchCalls, 2);
  assert.equal(state.branchExists, true);
  assert.deepEqual(enqueued, [taskId]);
});

test("recovers a saved execution checkpoint without repeating Git writes", async () => {
  const store = createStore(awaitingApprovalTask(), { failSaveAt: 3 });
  const { state, adapter } = createAdapterState();
  const enqueued = [];
  const handle = handlerFor({ store, adapter, enqueueCalls: enqueued });
  const taskHash = store.current().proposalHash;

  await assert.rejects(handle("engineering-task-approve", { taskId, taskHash }, owner), /simulated durable-store interruption/);
  assert.equal(store.current().state, "executing");
  assert.equal(store.current().result.commitSha, commitSha);

  const recovered = await handle("engineering-task-approve", { taskId, taskHash }, owner);
  assert.equal(recovered.task.state, "testing");
  assert.equal(recovered.recoveredExecution, true);
  assert.equal(state.treeWrites, 1);
  assert.equal(state.commitWrites, 1);
  assert.equal(state.branchCalls, 1);
  assert.deepEqual(enqueued, [taskId]);
});

test("finalization phase verifies the exact proposal hash and records owner-review readiness", async () => {
  const store = createStore(awaitingApprovalTask());
  const { adapter } = createAdapterState();
  const handle = handlerFor({ store, adapter });
  const taskHash = store.current().proposalHash;
  await handle("engineering-task-approve", { taskId, taskHash }, owner);

  const finalized = await handle("engineering-task-approve", {
    taskId, taskHash, phase: "finalize"
  }, owner);
  assert.equal(finalized.task.state, "ready_for_review");
  assert.equal(finalized.readyForOwnerReview, true);
  assert.equal(finalized.ci.requiredJobCount, 9);
  assert.equal(finalized.merged, false);
  assert.equal(finalized.deployed, false);
});

test("rejects a finalization phase bound to a different proposal hash", async () => {
  const store = createStore(awaitingApprovalTask());
  const { adapter } = createAdapterState();
  const handle = handlerFor({ store, adapter });
  await handle("engineering-task-approve", { taskId, taskHash: store.current().proposalHash }, owner);
  await assert.rejects(handle("engineering-task-approve", {
    taskId, taskHash: "f".repeat(64), phase: "finalize"
  }, owner), /exact approved proposal hash/);
});
