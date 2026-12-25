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
        return { sha: state.branchCommitSha, treeSha, parentShas: [baseSha] };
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
    id: 654321, name: "ASTRION quality checks", workflow_id: 455643523,
    path: ".github/workflows/quality.yml", repository: { full_name: "Astrion-AGI/astrion-core" }, event: "push",
    status: "completed", conclusion: "success", head_sha: commitSha
  };
}
function successfulJobs() {
  return REQUIRED_ASTRION_CI_JOBS.map((name, index) => ({
    id: index + 1, name, status: "completed", conclusion: "success"
  }));
}

function handlerFor({ store, adapter, ciReaderFactory, enqueueCalls = [], now = Date.now, claimIdFactory }) {
  return createEngineeringTaskCommandHandler({
    store,
    getGitHubToken: () => "test-github-token",
    adapterFactory: () => adapter,
    now,
    ...(claimIdFactory ? { claimIdFactory } : {}),
    ciReaderFactory: ciReaderFactory || (() => ({
      async findLatestQualityRun() { return { runId: 654321, status: "completed", conclusion: "success" }; },
      async fetchEvidence() { return { run: successfulRun(), jobs: successfulJobs() }; }
    })),
    enqueueFinalization: async id => { enqueueCalls.push(id); return "finalize-command-id"; }
  });
}

test("keeps autonomous planning disabled unless both explicit free-provider gates are enabled", async () => {
  const task = createEngineeringTask({
    taskId, objective: "Prepare a small source change.", requestedBy: owner,
    repository: "Astrion-AGI/astrion-core", baseRef: "main"
  });
  const store = createStore(task);
  let inspectionCalls = 0;
  const handle = createEngineeringTaskCommandHandler({
    store,
    getGitHubToken: () => "read-token",
    env: { ASTRION_EVO_AUTOPREPARE_ENABLED: "false", ASTRION_EVO_FREE_PROVIDER_CONFIRMED: "true" },
    inspectorFactory: () => async () => { inspectionCalls += 1; throw new Error("must not inspect"); },
    planFactory: async () => { throw new Error("must not call model"); },
    proposalFactory: async () => { throw new Error("must not call model"); }
  });
  await assert.rejects(handle("engineering-task-create", {
    taskId, objective: task.objective, repository: "Astrion-AGI/astrion-core", baseRef: "main", autoGenerate: true
  }, owner), /Autonomous planning is disabled/);
  assert.equal(store.current().state, "queued");
  assert.equal(inspectionCalls, 0);
});

test("refuses paid or unapproved providers before repository inspection", async () => {
  const task = createEngineeringTask({
    taskId, objective: "Prepare a bounded source change.", requestedBy: owner,
    repository: "Astrion-AGI/astrion-core", baseRef: "main"
  });
  const store = createStore(task);
  let inspectionCalls = 0;
  const handle = createEngineeringTaskCommandHandler({
    store,
    getGitHubToken: () => "read-token",
    env: {
      ASTRION_EVO_AUTOPREPARE_ENABLED: "true",
      ASTRION_EVO_FREE_PROVIDER_CONFIRMED: "true",
      ASTRION_EVO_PROVIDER: "openai"
    },
    inspectorFactory: () => async () => { inspectionCalls += 1; throw new Error("must not inspect"); }
  });
  await assert.rejects(handle("engineering-task-attach", { taskId, autoGenerate: true }, owner), /only the configured Groq provider/);
  assert.equal(inspectionCalls, 0);
  assert.equal(store.current().state, "queued");
});

test("autonomously inspects, plans and proposes without writing, then waits for owner approval", async () => {
  const task = createEngineeringTask({
    taskId, objective: "Add a bounded source helper.", requestedBy: owner,
    repository: "Astrion-AGI/astrion-core", baseRef: "main"
  });
  const store = createStore(task);
  const calls = [];
  const planSteps = [
    { id: "inspect", kind: "inspect", description: "Inspect relevant source and tests." },
    { id: "implement", kind: "code_generate", description: "Prepare the smallest source proposal." },
    { id: "test", kind: "test", description: "Verify the proposed helper." },
    { id: "review", kind: "review", description: "Prepare the owner review summary." }
  ];
  const generatedProposal = {
    objective: task.objective,
    files: [{ path: "evo/generated-helper.mjs", operation: "create", content: "export const generated = true;\\n" }]
  };
  const handle = createEngineeringTaskCommandHandler({
    store,
    getGitHubToken: () => "read-token",
    env: { ASTRION_EVO_AUTOPREPARE_ENABLED: "true", ASTRION_EVO_FREE_PROVIDER_CONFIRMED: "true", ASTRION_EVO_PROVIDER: "groq", ASTRION_GROQ_API_KEY: "test-groq-key" },
    inspectorFactory: ({ token }) => async args => {
      calls.push({ stage: "inspect", token, args });
      return {
        commitSha: baseSha, treeSha: baseTreeSha,
        files: [{ path: "evo/code-agent/engineering-orchestrator.mjs", sha: fileSha, content: fileContent }],
        repositoryContext: "{ inspected repository evidence }",
        inspectedFileCount: 1, inspectedBytes: Buffer.byteLength(fileContent)
      };
    },
    planFactory: async args => {
      calls.push({ stage: "plan", args });
      return { steps: planSteps };
    },
    proposalFactory: async args => {
      calls.push({ stage: "proposal", args });
      return generatedProposal;
    }
  });

  const result = await handle("engineering-task-attach", { taskId, autoGenerate: true }, owner);
  assert.equal(result.task.state, "awaiting_approval");
  assert.equal(result.requiresOwnerApproval, true);
  assert.equal(result.writesPerformed, false);
  assert.equal(result.task.proposalHash.length, 64);
  assert.equal(result.task.approvals.length, 0);
  assert.deepEqual(calls.map(call => call.stage), ["inspect", "plan", "proposal"]);
  assert.equal(calls[0].token, "read-token");
  assert.equal(calls[1].args.repositoryContext, "{ inspected repository evidence }");
  assert.equal(calls[2].args.repositoryFiles.length, 1);
});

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

test("recovers a branch created before the checkpoint save after the execution lease expires", async () => {
  const store = createStore(awaitingApprovalTask(), { failSaveAt: 2 });
  const { state, adapter } = createAdapterState();
  const enqueued = [];
  let clock = Date.now();
  const handle = handlerFor({ store, adapter, enqueueCalls: enqueued, now: () => clock });
  const taskHash = store.current().proposalHash;

  await assert.rejects(handle("engineering-task-approve", { taskId, taskHash }, owner), /simulated durable-store interruption/);
  assert.equal(store.current().state, "executing");
  assert.equal(state.branchExists, true);
  await assert.rejects(handle("engineering-task-approve", { taskId, taskHash }, owner), /active execution claim/);

  clock += 16 * 60_000;
  const recovered = await handle("engineering-task-approve", { taskId, taskHash }, owner);
  assert.equal(recovered.task.state, "testing");
  assert.equal(recovered.execution.commitSha, commitSha);
  assert.equal(state.branchCalls, 2);
  assert.equal(state.branchExists, true);
  assert.deepEqual(enqueued, [taskId]);
});

test("atomic execution claim prevents a concurrent worker from starting duplicate writes", async () => {
  const store = createStore(awaitingApprovalTask());
  const { state, adapter } = createAdapterState();
  let entered;
  let release;
  const enteredPromise = new Promise(resolve => { entered = resolve; });
  const gate = new Promise(resolve => { release = resolve; });
  adapter.createTree = async () => {
    state.treeWrites += 1;
    entered();
    await gate;
    return { sha: treeSha };
  };
  const handle = handlerFor({ store, adapter });
  const taskHash = store.current().proposalHash;
  const first = handle("engineering-task-approve", { taskId, taskHash }, owner);
  await enteredPromise;
  assert.equal(store.current().state, "executing");
  assert.equal(store.current().approvals[0].consumed, true);
  await assert.rejects(handle("engineering-task-approve", { taskId, taskHash }, owner), /active execution claim/);
  release();
  const completed = await first;
  assert.equal(completed.task.state, "testing");
  assert.equal(state.treeWrites, 1);
  assert.equal(state.commitWrites, 1);
  assert.equal(state.branchCalls, 1);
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


test("rejects a different owner before any approval or repository write", async () => {
  const store = createStore(awaitingApprovalTask());
  const { state, adapter } = createAdapterState();
  const handle = handlerFor({ store, adapter });
  await assert.rejects(handle("engineering-task-approve", {
    taskId, taskHash: store.current().proposalHash
  }, "00000000-0000-4000-8000-000000000002"), /not found for this owner/);
  assert.equal(store.saveCalls, 0);
  assert.equal(state.treeWrites, 0);
  assert.equal(state.branchCalls, 0);
});

test("rejects an altered proposal hash before recording approval", async () => {
  const store = createStore(awaitingApprovalTask());
  const { state, adapter } = createAdapterState();
  const handle = handlerFor({ store, adapter });
  await assert.rejects(handle("engineering-task-approve", {
    taskId, taskHash: "f".repeat(64)
  }, owner), /Approval must bind to the exact SHA-256 code proposal/);
  assert.equal(store.current().state, "awaiting_approval");
  assert.equal(state.treeWrites, 0);
  assert.equal(state.branchCalls, 0);
});

test("keeps the task in testing and emits retryable CI-pending while exact-commit checks run", async () => {
  const store = createStore(awaitingApprovalTask());
  const { adapter } = createAdapterState();
  const handle = handlerFor({
    store, adapter,
    ciReaderFactory: () => ({
      async findLatestQualityRun() {
        return { runId: 654321, status: "in_progress", conclusion: null };
      },
      async fetchEvidence() { throw new Error("must not read incomplete CI evidence"); }
    })
  });
  const taskHash = store.current().proposalHash;
  await handle("engineering-task-approve", { taskId, taskHash }, owner);
  await assert.rejects(
    handle("engineering-task-approve", { taskId, taskHash, phase: "finalize" }, owner),
    error => error.code === "ASTRION_CI_PENDING" && error.statusCode === 503
  );
  assert.equal(store.current().state, "testing");
});

test("rejects CI evidence for a different commit without advancing task state", async () => {
  const store = createStore(awaitingApprovalTask());
  const { adapter } = createAdapterState();
  const handle = handlerFor({
    store, adapter,
    ciReaderFactory: () => ({
      async findLatestQualityRun() {
        return { runId: 654321, status: "completed", conclusion: "success" };
      },
      async fetchEvidence() {
        return {
          run: { ...successfulRun(), head_sha: "f".repeat(40) },
          jobs: successfulJobs()
        };
      }
    })
  });
  const taskHash = store.current().proposalHash;
  await handle("engineering-task-approve", { taskId, taskHash }, owner);
  await assert.rejects(
    handle("engineering-task-approve", { taskId, taskHash, phase: "finalize" }, owner),
    /different commit/i
  );
  assert.equal(store.current().state, "testing");
});

test("repeated finalization after owner-review readiness is idempotent", async () => {
  const store = createStore(awaitingApprovalTask());
  const { adapter } = createAdapterState();
  const handle = handlerFor({ store, adapter });
  const taskHash = store.current().proposalHash;
  await handle("engineering-task-approve", { taskId, taskHash }, owner);
  const first = await handle("engineering-task-approve", { taskId, taskHash, phase: "finalize" }, owner);
  const savesAfterSuccess = store.saveCalls;
  const second = await handle("engineering-task-approve", { taskId, taskHash, phase: "finalize" }, owner);
  assert.equal(first.task.state, "ready_for_review");
  assert.equal(second.alreadyFinalized, true);
  assert.equal(store.saveCalls, savesAfterSuccess);
});


function planningTask() {
  let task = createEngineeringTask({
    taskId, objective: "Prepare a bounded engineering proposal.",
    requestedBy: owner, repository: "Astrion-AGI/astrion-core", baseRef: "main"
  });
  task = transitionEngineeringTask(task, { to: "inspecting", actor: "worker", message: "Inspect." });
  return transitionEngineeringTask(task, { to: "planning", actor: "worker", message: "Plan." });
}

const planSteps = [
  { id: "inspect", kind: "inspect", description: "Inspect the target files." },
  { id: "implement", kind: "code_generate", description: "Prepare the bounded proposal." },
  { id: "test", kind: "test", description: "Verify the change." },
  { id: "review", kind: "review", description: "Prepare owner review." }
];

function preparationDependencies(counters = {}) {
  const source = { path: "evo/handler-fixture.mjs", sha: fileSha, content: fileContent };
  return {
    env: {
      ASTRION_EVO_AUTOPREPARE_ENABLED: "true",
      ASTRION_EVO_FREE_PROVIDER_CONFIRMED: "true",
      ASTRION_EVO_PROVIDER: "groq",
      ASTRION_GROQ_API_KEY: "test-groq-key"
    },
    inspectorFactory: ({ token }) => async input => {
      assert.equal(token, "read-only-test-token");
      assert.equal(input.token, token);
      counters.inspect = (counters.inspect || 0) + 1;
      return {
        repositoryContext: "ASTRION engineering test fixture.",
        files: [source], commitSha: baseSha, treeSha: baseTreeSha,
        inspectedFileCount: 1, inspectedBytes: Buffer.byteLength(fileContent)
      };
    },
    planFactory: async () => {
      counters.plan = (counters.plan || 0) + 1;
      return { steps: planSteps };
    },
    proposalFactory: async () => {
      counters.proposal = (counters.proposal || 0) + 1;
      return proposal;
    }
  };
}

test("autonomous preparation is explicitly gated and stops at owner approval", async () => {
  const store = createStore(planningTask());
  const counters = {};
  const dependencies = preparationDependencies(counters);
  const handle = createEngineeringTaskCommandHandler({
    store, getGitHubToken: () => "read-only-test-token", ...dependencies
  });
  const result = await handle("engineering-task-attach", { taskId, autoGenerate: true }, owner);
  assert.equal(result.task.state, "awaiting_approval");
  assert.equal(result.requiresOwnerApproval, true);
  assert.equal(result.writesPerformed, false);
  assert.equal(result.externalOperationsAllowed, false);
  assert.equal(result.planStepCount, 4);
  assert.match(result.proposalHash, /^[a-f0-9]{64}$/);
  assert.deepEqual(counters, { inspect: 1, plan: 1, proposal: 1 });
});

test("autonomous preparation reuses a persisted plan after proposal-generation failure", async () => {
  const store = createStore(planningTask());
  const counters = {};
  const dependencies = preparationDependencies(counters);
  let failProposal = true;
  const handle = createEngineeringTaskCommandHandler({
    store, getGitHubToken: () => "read-only-test-token",
    ...dependencies,
    proposalFactory: async input => {
      counters.proposal = (counters.proposal || 0) + 1;
      if (failProposal) { failProposal = false; throw new Error("simulated provider interruption"); }
      return proposal;
    }
  });
  await assert.rejects(handle("engineering-task-attach", { taskId, autoGenerate: true }, owner), /provider interruption/);
  assert.equal(store.current().state, "planning");
  assert.equal(store.current().plan.length, 4);

  const recovered = await handle("engineering-task-attach", { taskId, autoGenerate: true }, owner);
  assert.equal(recovered.task.state, "awaiting_approval");
  assert.equal(counters.plan, 1);
  assert.equal(counters.proposal, 2);
});

test("autonomous preparation reuses both persisted checkpoints after final state-write failure", async () => {
  const store = createStore(planningTask(), { failSaveAt: 3 });
  const counters = {};
  const handle = createEngineeringTaskCommandHandler({
    store, getGitHubToken: () => "read-only-test-token",
    ...preparationDependencies(counters)
  });
  await assert.rejects(handle("engineering-task-attach", { taskId, autoGenerate: true }, owner), /durable-store interruption/);
  assert.equal(store.current().state, "planning");
  assert.ok(store.current().proposal);
  const recovered = await handle("engineering-task-attach", { taskId, autoGenerate: true }, owner);
  assert.equal(recovered.task.state, "awaiting_approval");
  assert.deepEqual(counters, { inspect: 1, plan: 1, proposal: 1 });
  assert.equal(recovered.inspection, null);
});

test("autonomous preparation remains disabled without both explicit environment gates", async () => {
  const store = createStore(planningTask());
  const handle = createEngineeringTaskCommandHandler({
    store, getGitHubToken: () => "read-only-test-token",
    env: { ASTRION_EVO_AUTOPREPARE_ENABLED: "true" }
  });
  await assert.rejects(
    handle("engineering-task-attach", { taskId, autoGenerate: true }, owner),
    /Autonomous planning is disabled/
  );
  assert.equal(store.saveCalls, 0);
  assert.equal(store.current().state, "planning");

  const geminiStore = createStore(planningTask());
  const geminiHandle = createEngineeringTaskCommandHandler({
    store: geminiStore, getGitHubToken: () => "read-only-test-token",
    env: {
      ASTRION_EVO_AUTOPREPARE_ENABLED: "true",
      ASTRION_EVO_FREE_PROVIDER_CONFIRMED: "true",
      ASTRION_EVO_PROVIDER: "gemini"
    }
  });
  await assert.rejects(
    geminiHandle("engineering-task-attach", { taskId, autoGenerate: true }, owner),
    /only the configured Groq provider/
  );
  assert.equal(geminiStore.saveCalls, 0);
});


test("refuses autonomous preparation before task mutation when the Groq credential is absent", async () => {
  const task = createEngineeringTask({
    taskId, objective: "Prepare a bounded source change.", requestedBy: owner,
    repository: "Astrion-AGI/astrion-core", baseRef: "main"
  });
  const store = createStore(task);
  let inspectionCalls = 0;
  const handle = createEngineeringTaskCommandHandler({
    store,
    getGitHubToken: () => "read-only-test-token",
    env: {
      ASTRION_EVO_AUTOPREPARE_ENABLED: "true",
      ASTRION_EVO_FREE_PROVIDER_CONFIRMED: "true",
      ASTRION_EVO_PROVIDER: "groq"
    },
    inspectorFactory: () => async () => { inspectionCalls += 1; throw new Error("must not inspect"); }
  });
  await assert.rejects(
    handle("engineering-task-attach", { taskId, autoGenerate: true }, owner),
    /ASTRION_GROQ_API_KEY credential/
  );
  assert.equal(store.saveCalls, 0);
  assert.equal(store.current().state, "queued");
  assert.equal(inspectionCalls, 0);
});

test("lists saved engineering tasks only through the authenticated owner scope", async () => {
  const store = createStore(awaitingApprovalTask());
  const calls = [];
  store.listForOwner = async (ownerId, limit) => {
    calls.push({ ownerId, limit });
    return [{ task_id: taskId, state: "awaiting_approval", revision: 5 }];
  };
  const { adapter } = createAdapterState();
  const handle = handlerFor({ store, adapter });
  const result = await handle("engineering-task-list", { limit: 10 }, owner);
  assert.equal(result.count, 1);
  assert.equal(result.tasks[0].task_id, taskId);
  assert.deepEqual(calls, [{ ownerId: owner, limit: 10 }]);
  await assert.rejects(handle("engineering-task-list", { limit: 10 }, null), /authenticated owner/);
});


test("generic task transition cannot forge testing or owner-review readiness with caller evidence", async () => {
  const store = createStore(awaitingApprovalTask());
  const { adapter } = createAdapterState();
  const handle = handlerFor({ store, adapter });
  const taskHash = store.current().proposalHash;
  await handle("engineering-task-approve", { taskId, taskHash }, owner);
  const testingSnapshot = store.current();
  assert.equal(testingSnapshot.state, "testing");

  await assert.rejects(handle("engineering-task-transition", {
    taskId, to: "ready_for_review", message: "fake CI",
    evidence: { ci: { verified: true, conclusion: "success", requiredJobCount: 9 } }
  }, owner), /dedicated verified workflow/);
  await assert.rejects(handle("engineering-task-transition", {
    taskId, to: "testing", message: "forge checkpoint",
    evidence: { branch: "evo/task-" + taskId, commitSha, treeSha, baseCommitSha: baseSha, approvalConsumed: true }
  }, owner), /dedicated verified workflow/);
  assert.equal(store.current().state, "testing");
  assert.equal(store.current().revision, testingSnapshot.revision);
});

test("orchestrator requires controller checkpoint and exact verified CI before protected states", async () => {
  const { transitionEngineeringTask } = await import("./engineering-orchestrator.mjs");
  const executing = {
    ...awaitingApprovalTask(),
    state: "executing",
    approvals: [{ scope: "exact-code-task", approvedBy: owner, taskHash: awaitingApprovalTask().proposalHash, consumed: true }]
  };
  assert.throws(() => transitionEngineeringTask(executing, {
    to: "testing", actor: "evo-worker", message: "fake checkpoint",
    evidence: { branch: "evo/task-" + taskId, commitSha, treeSha, baseCommitSha: baseSha, approvalConsumed: true }
  }), /dedicated controller/);
  const testing = {
    ...executing, state: "testing",
    result: { branch: "evo/task-" + taskId, commitSha, treeSha, baseCommitSha: baseSha, approvalConsumed: true }
  };
  assert.throws(() => transitionEngineeringTask(testing, {
    to: "ready_for_review", actor: "evo-worker", message: "fake CI",
    evidence: { ci: { verified: true, workflow: "ASTRION quality checks", conclusion: "success", commitSha, requiredJobCount: 9, jobs: Array(9).fill({}), evidenceSha256: "a".repeat(64) } }
  }), /verified nine-job CI evidence/);
});

test("stale CI finalizer cannot overwrite a newer durable task revision", async () => {
  const store = createStore(awaitingApprovalTask());
  const { adapter } = createAdapterState();
  let releaseEvidence;
  let evidenceStarted;
  const evidenceGate = new Promise(resolve => { releaseEvidence = resolve; });
  const started = new Promise(resolve => { evidenceStarted = resolve; });
  const handle = handlerFor({
    store,
    adapter,
    ciReaderFactory: () => ({
      async findLatestQualityRun() {
        return { runId: 654321, status: "completed", conclusion: "success" };
      },
      async fetchEvidence() {
        evidenceStarted();
        await evidenceGate;
        return { run: successfulRun(), jobs: successfulJobs() };
      }
    })
  });
  const taskHash = store.current().proposalHash;
  await handle("engineering-task-approve", { taskId, taskHash }, owner);
  const finalizing = handle("engineering-task-approve", {
    taskId, taskHash, phase: "finalize"
  }, owner);
  await started;

  const current = store.current();
  const stopped = transitionEngineeringTask(current, {
    to: "blocked",
    actor: "evo-controller",
    message: "A newer controller decision superseded CI finalization."
  });
  await store.save(stopped, current.revision);
  releaseEvidence();

  await assert.rejects(finalizing, /optimistic revision conflict/);
  assert.equal(store.current().state, "blocked");
  assert.equal(store.current().revision, stopped.revision);
});
