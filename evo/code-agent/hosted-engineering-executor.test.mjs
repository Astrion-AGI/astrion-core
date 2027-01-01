import test from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { executeApprovedEngineeringTask, selectHostedTestSuites } from "./hosted-engineering-executor.mjs";
import { validateCodeTask } from "./write-policy.mjs";
import { assertVilforgeContinuumIntegrity } from "./vilforge-continuum.mjs";

const now = Date.now();
const owner = "00000000-0000-4000-8000-000000000001";
const proposal = {
  objective: "Add a safe hosted executor test fixture.",
  files: [{
    path: "evo/code-agent/hosted-fixture.mjs",
    operation: "create",
    content: "export const hostedFixture = true;\n"
  }]
};
const validated = validateCodeTask(proposal);
const proposalHash = createHash("sha256").update(JSON.stringify(validated)).digest("hex");
const sandboxEvidence = { sandboxed: true, testIdentity: "uid:65534", network: "loopback-only" };

function executingTask(overrides = {}) {
  return {
    schemaVersion: 1,
    taskId: "task-hosted-exec-0001",
    objective: "Build the hosted E.V.O. executor.",
    requestedBy: owner,
    repository: "Astrion-AGI/astrion-core",
    baseRef: "feat/astrion-racing-foundation",
    baseSha: "a".repeat(40),
    state: "executing",
    revision: 5,
    createdAt: new Date(now - 60_000).toISOString(),
    updatedAt: new Date(now - 1000).toISOString(),
    plan: [{ id: "inspect", order: 1, kind: "inspect", description: "Inspect files.", requiresApproval: false }],
    approvals: [{
      scope: "exact-code-task",
      approvedBy: owner,
      taskHash: proposalHash,
      baseRef: "feat/astrion-racing-foundation",
      baseSha: "a".repeat(40),
      expiresAt: now - 1000,
      consumed: true,
      consumedAt: new Date(now - 2000).toISOString()
    }],
    proposal: validated,
    proposalHash,
    result: null,
    error: null,
    events: [],
    ...overrides
  };
}

function persistedCheckpoint(task, { passed = true, repairAttempt = 0 } = {}) {
  const suites = selectHostedTestSuites(task.proposal);
  const tests = suites.map(suite => ({
    suite,
    passed,
    sandboxVerified: true,
    sandboxed: true,
    testIdentity: "uid:65534",
    network: "loopback-only",
    durationMs: 10,
    output: passed ? "ok" : "fixture failure"
  }));
  const passedSuites = tests.filter(item => item.passed).map(item => item.suite);
  return {
    repairAttempt,
    testOutput: tests.filter(item => !item.passed).map(item => "[" + item.suite + "]\n" + item.output).join("\n\n"),
    passedSuites,
    hostedExecution: {
      status: passed ? "verified" : "tests_failed",
      testsPassed: passed,
      sandboxVerified: true,
      baseRef: task.baseRef,
      baseSha: task.baseSha,
      branch: "evo/task-" + createHash("sha256").update(task.taskId).digest("hex").slice(0, 20),
      changedFiles: task.proposal.files.map(file => file.path),
      tests,
      startedAt: new Date(now - 1000).toISOString(),
      completedAt: new Date(now).toISOString(),
      commitCreated: false,
      pullRequestCreated: false
    }
  };
}

function createStore(initial) {
  let current = { snapshot: initial, revision: initial.revision };
  const saves = [];
  return {
    saves,
    get current() { return current; },
    async save(task, expectedRevision) {
      assert.equal(expectedRevision, current.revision);
      assert.equal(task.revision, expectedRevision + 1);
      current = { snapshot: task, revision: task.revision };
      saves.push(task.state);
      return current;
    }
  };
}

const workspace = {
  async createWorkspaceTask(args) {
    assert.equal(args.taskId, "task-hosted-exec-0001");
    assert.equal(args.allowFetchedBase, true);
    assert.equal(args.baseRef, "feat/astrion-racing-foundation");
    assert.equal(args.approval.taskHash, proposalHash);
    assert.match(args.approval.branch, /^evo\/task-[a-f0-9]{20}$/);
    assert.match(args.approval.nonce, /^[a-f0-9]{32}$/);
    return { changedFiles: ["evo/code-agent/hosted-fixture.mjs"], diffStat: "1 file changed" };
  },
  async removeWorkspaceTask({ taskId }) { return { removed: true, taskId }; }
};

test("persists CONTINUUM VIE/LBD/FORGE/validation/review gates for INFERNO R car builds", async () => {
  const carProposal = validateCodeTask({
    objective: "Improve the ASTRION INFERNO R body shell.",
    files: [{
      path: "games/astrion-racing/scripts/vilforge-continuum-fixture.gd",
      operation: "create",
      content: "extends RefCounted\n"
    }]
  });
  const carProposalHash = createHash("sha256").update(JSON.stringify(carProposal)).digest("hex");
  const task = executingTask({
    objective: "Build ASTRION INFERNO R through VILFORGE.",
    proposal: carProposal,
    proposalHash: carProposalHash,
    quadraReview: {
      reviewRecordId: "quadra-fixture-review",
      reviewedArtifactHash: "b".repeat(64),
      sourceSnapshotHash: "c".repeat(64),
      evidenceHash: "d".repeat(64),
      planHash: "e".repeat(64),
      proposalHash: carProposalHash,
      baseSha: "a".repeat(40),
      unanimousModelVote: true,
      requiredProviders: ["groq", "openrouter", "clod", "cloudflare"],
      contributions: ["groq", "openrouter", "clod", "cloudflare"].map(provider => ({
        provider, status: "completed", model: "fixture-model", outputHash: "f".repeat(64)
      }))
    },
    approvals: [{
      scope: "exact-code-task", approvedBy: owner, taskHash: carProposalHash,
      baseRef: "feat/astrion-racing-foundation", baseSha: "a".repeat(40),
      expiresAt: now + 60_000, consumed: true, consumedAt: new Date(now - 1000).toISOString()
    }]
  });
  const store = createStore(task);
  const result = await executeApprovedEngineeringTask({
    stored: { snapshot: task, revision: task.revision },
    store,
    workspace: {
      async createWorkspaceTask(args) { return { changedFiles: args.task.files.map(file => file.path), diffStat: "1 file changed" }; },
      async removeWorkspaceTask({ taskId }) { return { removed: true, taskId }; }
    },
    runTests: async ({ suite }) => ({ suite, passed: true, durationMs: 12, output: "ok", ...sandboxEvidence }),
    baseSha: "a".repeat(40), now,
    nonceFactory: () => "a".repeat(32)
  });
  const mission = result.snapshot.vilforgeContinuum;
  assert.ok(mission, "car build must persist its CONTINUUM mission checkpoint");
  assert.equal(assertVilforgeContinuumIntegrity(mission), true);
  assert.equal(mission.missionId, "astrion-inferno-r");
  assert.equal(mission.stages.LBD.status, "completed");
  assert.equal(mission.stages.FORGE.status, "completed");
  assert.equal(mission.stages.VALIDATION.status, "completed");
  assert.equal(mission.stages.RENDERED_INSPECTION.status, "awaiting_evidence");
  assert.equal(mission.stages.VIE.status, "awaiting_evidence");
  assert.equal(mission.stages.INDEPENDENT_REVIEW.status, "awaiting_evidence");
  assert.equal(mission.baselineCommit, "a".repeat(40));
});

test("selects only fixed repository-owned suites based on changed roots", () => {
  assert.deepEqual(selectHostedTestSuites(proposal), ["code-agent", "browser-agent"]);
  assert.deepEqual(selectHostedTestSuites({
    objective: "Product update",
    files: [{ path: "product/quote-calculator.mjs", operation: "create", content: "export {};\n" }]
  }), ["code-agent", "product"]);
  assert.deepEqual(selectHostedTestSuites({
    objective: "Prototype update",
    files: [{ path: "prototype/demo.mjs", operation: "create", content: "export {};\n" }]
  }), ["code-agent", "prototype"]);
});

test("executes an expired-but-validly-consumed approval and reaches ready_for_review after all tests pass", async () => {
  const task = executingTask();
  const store = createStore(task);
  let workspaceCalls = 0;
  const result = await executeApprovedEngineeringTask({
    stored: { snapshot: task, revision: task.revision },
    store,
    workspace: { async createWorkspaceTask(args) { workspaceCalls++; return workspace.createWorkspaceTask(args); }, async removeWorkspaceTask(args) { return workspace.removeWorkspaceTask(args); } },
    runTests: async ({ suite }) => ({ suite, passed: true, durationMs: 12, output: "ok", sandboxed: true, testIdentity: "uid:65534", network: "loopback-only" }),
    baseSha: "a".repeat(40),
    now,
    nonceFactory: () => "b".repeat(32)
  });
  assert.equal(result.status, "ready_for_review");
  assert.equal(workspaceCalls, 1);
  assert.deepEqual(store.saves, ["testing", "testing", "ready_for_review"]);
  assert.equal(result.evidence.testsPassed, true);
  assert.ok(result.evidence.tests.every(item => item.sandboxed === true && item.testIdentity === "uid:65534" && item.network === "loopback-only"));
  assert.equal(result.evidence.commitCreated, false);
  assert.equal(result.evidence.pullRequestCreated, false);
  assert.equal(result.snapshot.state, "ready_for_review");
});

test("stops after lease loss during tests and does not finalize or repair the task", async () => {
  const task = executingTask();
  const store = createStore(task);
  const controller = new AbortController();
  await assert.rejects(executeApprovedEngineeringTask({
    stored: { snapshot: task, revision: task.revision },
    store,
    workspace,
    runTests: async () => {
      controller.abort(new Error("lease lost"));
      return { passed: true, ...sandboxEvidence };
    },
    baseSha: "a".repeat(40),
    now,
    nonceFactory: () => "e".repeat(32),
    signal: controller.signal
  }), /lease lost/);
  assert.deepEqual(store.saves, ["testing"]);
  assert.equal(store.current.snapshot.result.hostedExecution.status, "execution_started");
});

test("persists a non-replayable execution marker before the first workspace write", async () => {
  const task = executingTask();
  const store = createStore(task);
  let markerObserved = false;
  const result = await executeApprovedEngineeringTask({
    stored: { snapshot: task, revision: task.revision },
    store,
    workspace: {
      async createWorkspaceTask(args) {
        markerObserved = store.current.snapshot.state === "testing" &&
          store.current.snapshot.result.hostedExecution.status === "execution_started" &&
          store.current.snapshot.result.hostedExecution.tests.length === 0;
        return workspace.createWorkspaceTask(args);
      },
      async removeWorkspaceTask(args) { return workspace.removeWorkspaceTask(args); }
    },
    runTests: async () => ({ passed: true, ...sandboxEvidence }),
    baseSha: "a".repeat(40),
    now,
    nonceFactory: () => "f".repeat(32)
  });
  assert.equal(markerObserved, true);
  assert.equal(result.status, "ready_for_review");
});

test("persists failed test evidence and opens a bounded repair cycle", async () => {
  const task = executingTask();
  const store = createStore(task);
  const result = await executeApprovedEngineeringTask({
    stored: { snapshot: task, revision: task.revision },
    store,
    workspace,
    runTests: async ({ suite }) => ({ suite, passed: suite === "code-agent", output: "fixture failure", ...sandboxEvidence }),
    baseSha: "a".repeat(40),
    now,
    nonceFactory: () => "c".repeat(32)
  });
  assert.equal(result.status, "repairing");
  assert.equal(result.evidence.testsPassed, false);
  assert.ok(result.evidence.tests.some(item => !item.passed));
  assert.match(result.snapshot.result.testOutput, /fixture failure/);
  assert.equal(result.snapshot.result.repairAttempt, 0);
  assert.deepEqual(store.saves, ["testing", "testing", "repairing"]);
});

test("blocks passing test output when sandbox identity or network evidence is missing", async () => {
  const task = executingTask();
  const store = createStore(task);
  const result = await executeApprovedEngineeringTask({
    stored: { snapshot: task, revision: task.revision },
    store,
    workspace,
    runTests: async () => ({ passed: true }),
    baseSha: "a".repeat(40),
    now,
    nonceFactory: () => "9".repeat(32)
  });
  assert.equal(result.status, "blocked");
  assert.equal(result.evidence.status, "sandbox_unverified");
  assert.equal(result.evidence.testsPassed, false);
  assert.equal(result.evidence.sandboxVerified, false);
  assert.deepEqual(store.saves, ["testing", "testing", "blocked"]);
});

test("blocks further repair when the bounded repair attempt limit is reached", async () => {
  const task = executingTask({ result: { repairAttempt: 2 } });
  const store = createStore(task);
  const result = await executeApprovedEngineeringTask({
    stored: { snapshot: task, revision: task.revision }, store, workspace,
    runTests: async ({ suite }) => ({ suite, passed: false, output: "still failing", ...sandboxEvidence }),
    baseSha: "a".repeat(40), now, nonceFactory: () => "d".repeat(32)
  });
  assert.equal(result.status, "blocked");
  assert.equal(result.snapshot.result.repairAttempt, 2);
  assert.deepEqual(store.saves, ["testing", "testing", "blocked"]);
});

test("blocks an approval consumed after its expiry", async () => {
  const task = executingTask({
    approvals: [{
      scope: "exact-code-task", approvedBy: owner, taskHash: proposalHash,
      baseRef: "feat/astrion-racing-foundation", baseSha: "a".repeat(40),
      expiresAt: now - 3000, consumed: true, consumedAt: new Date(now - 1000).toISOString()
    }]
  });
  const store = createStore(task);
  let workspaceCalls = 0;
  const result = await executeApprovedEngineeringTask({
    stored: { snapshot: task, revision: task.revision }, store,
    workspace: { async createWorkspaceTask() { workspaceCalls++; }, async removeWorkspaceTask(args) { return workspace.removeWorkspaceTask(args); } },
    runTests: async () => ({ passed: true }),
    baseSha: "a".repeat(40), now
  });
  assert.equal(result.status, "blocked");
  assert.equal(workspaceCalls, 0);
});

test("recovers a worker stopped after test evidence was persisted without rewriting files", async () => {
  const task = executingTask({ state: "testing", revision: 8 });
  task.result = persistedCheckpoint(task);
  const store = createStore(task);
  let workspaceCalls = 0;
  const result = await executeApprovedEngineeringTask({
    stored: { snapshot: task, revision: task.revision }, store,
    workspace: { async createWorkspaceTask() { workspaceCalls++; }, async removeWorkspaceTask(args) { return workspace.removeWorkspaceTask(args); } },
    runTests: async () => { throw new Error("tests must not rerun"); },
    baseSha: "a".repeat(40), now
  });
  assert.equal(result.status, "ready_for_review");
  assert.equal(workspaceCalls, 0);
  assert.deepEqual(store.saves, ["ready_for_review"]);
});

test("recovers persisted failing test evidence into a bounded repair state", async () => {
  const task = executingTask({ state: "testing", revision: 8 });
  task.result = persistedCheckpoint(task, { passed: false, repairAttempt: 1 });
  const store = createStore(task);
  const result = await executeApprovedEngineeringTask({
    stored: { snapshot: task, revision: task.revision }, store, workspace,
    runTests: async () => { throw new Error("A recovered task must not rerun completed suites."); },
    baseSha: "a".repeat(40), now, nonceFactory: () => "e".repeat(32)
  });
  assert.equal(result.status, "repairing");
  assert.equal(result.snapshot.result.repairAttempt, 1);
  assert.match(result.snapshot.result.testOutput, /fixture failure/);
  assert.deepEqual(store.saves, ["repairing"]);
});

test("blocks an interrupted execution-start marker without replaying workspace writes", async () => {
  const task = executingTask({
    state: "testing",
    revision: 8,
    result: {
      repairAttempt: 0,
      hostedExecution: {
        status: "execution_started",
        testsPassed: false,
        tests: [],
        baseSha: "a".repeat(40)
      }
    }
  });
  const store = createStore(task);
  let workspaceCalls = 0;
  let testCalls = 0;
  const result = await executeApprovedEngineeringTask({
    stored: { snapshot: task, revision: task.revision },
    store,
    workspace: {
      async createWorkspaceTask() { workspaceCalls++; },
      async removeWorkspaceTask() { return { removed: true }; }
    },
    runTests: async () => { testCalls++; return { passed: true }; },
    baseSha: "a".repeat(40),
    now
  });
  assert.equal(result.status, "blocked");
  assert.equal(result.snapshot.result.hostedExecution.status, "interrupted");
  assert.equal(workspaceCalls, 0);
  assert.equal(testCalls, 0);
  assert.deepEqual(store.saves, ["blocked"]);
});

test("blocks if persisted testing state has no recoverable evidence", async () => {
  const task = executingTask({ state: "testing", revision: 8, result: null });
  const store = createStore(task);
  const result = await executeApprovedEngineeringTask({
    stored: { snapshot: task, revision: task.revision }, store,
    workspace, runTests: async () => ({ passed: true }),
    baseSha: "a".repeat(40), now
  });
  assert.equal(result.status, "blocked");
  assert.deepEqual(store.saves, ["blocked"]);
});

test("blocks when the hosted runner cannot establish an exact base commit", async () => {
  const task = executingTask();
  const store = createStore(task);
  let workspaceCalls = 0;
  const result = await executeApprovedEngineeringTask({
    stored: { snapshot: task, revision: task.revision }, store,
    workspace: { async createWorkspaceTask() { workspaceCalls++; }, async removeWorkspaceTask(args) { return workspace.removeWorkspaceTask(args); } },
    runTests: async () => ({ passed: true }),
    baseSha: "not-a-commit", now
  });
  assert.equal(result.status, "blocked");
  assert.equal(workspaceCalls, 0);
});

test("blocks when the current remote base differs from the owner-approved SHA", async () => {
  const task = executingTask();
  const store = createStore(task);
  let workspaceCalls = 0;
  const result = await executeApprovedEngineeringTask({
    stored: { snapshot: task, revision: task.revision }, store,
    workspace: { async createWorkspaceTask() { workspaceCalls++; }, async removeWorkspaceTask(args) { return workspace.removeWorkspaceTask(args); } },
    runTests: async () => ({ passed: true }),
    baseSha: "b".repeat(40), now
  });
  assert.equal(result.status, "blocked");
  assert.equal(result.snapshot.result.hostedExecution.reason, "base_commit_mismatch");
  assert.equal(workspaceCalls, 0);
});

test("blocks a checkpoint that omits a required test suite", async () => {
  const task = executingTask({ state: "testing", revision: 8 });
  task.result = persistedCheckpoint(task);
  task.result.hostedExecution.tests = task.result.hostedExecution.tests.filter(item => item.suite !== "browser-agent");
  const store = createStore(task);
  const result = await executeApprovedEngineeringTask({
    stored: { snapshot: task, revision: task.revision }, store, workspace,
    runTests: async () => { throw new Error("recovery must not rerun tests"); },
    baseSha: task.baseSha, now
  });
  assert.equal(result.status, "blocked");
  assert.equal(result.checkpoint.reason, "test_suite_coverage_incomplete");
  assert.equal(result.snapshot.result.hostedExecution.status, "checkpoint_rejected");
});

test("blocks a passing checkpoint whose test summary contradicts its test records", async () => {
  const task = executingTask({ state: "testing", revision: 8 });
  task.result = persistedCheckpoint(task);
  task.result.hostedExecution.tests[0].passed = false;
  const store = createStore(task);
  const result = await executeApprovedEngineeringTask({
    stored: { snapshot: task, revision: task.revision }, store, workspace,
    runTests: async () => { throw new Error("recovery must not rerun tests"); },
    baseSha: task.baseSha, now
  });
  assert.equal(result.status, "blocked");
  assert.equal(result.checkpoint.reason, "checkpoint_summary_inconsistent");
});

test("blocks a checkpoint bound to a different base commit or proposal hash", async () => {
  for (const tamper of [
    task => { task.result.hostedExecution.baseSha = "b".repeat(40); },
    task => { task.proposalHash = "f".repeat(64); }
  ]) {
    const task = executingTask({ state: "testing", revision: 8 });
    task.result = persistedCheckpoint(task);
    tamper(task);
    const store = createStore(task);
    const result = await executeApprovedEngineeringTask({
      stored: { snapshot: task, revision: task.revision }, store, workspace,
      runTests: async () => { throw new Error("recovery must not rerun tests"); },
      baseSha: task.baseSha, now
    });
    assert.equal(result.status, "blocked");
    assert.equal(result.snapshot.result.hostedExecution.status, "checkpoint_rejected");
  }
});

test("blocks a checkpoint that claims an unapproved changed-file set", async () => {
  const task = executingTask({ state: "testing", revision: 8 });
  task.result = persistedCheckpoint(task);
  task.result.hostedExecution.changedFiles = ["evo/unauthorized.mjs"];
  const store = createStore(task);
  const result = await executeApprovedEngineeringTask({
    stored: { snapshot: task, revision: task.revision }, store, workspace,
    runTests: async () => { throw new Error("recovery must not rerun tests"); },
    baseSha: task.baseSha, now
  });
  assert.equal(result.status, "blocked");
  assert.equal(result.checkpoint.reason, "execution_binding_mismatch");
});
