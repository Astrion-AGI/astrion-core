import test from "node:test";
import { createHash } from "node:crypto";
import assert from "node:assert/strict";
import {
  processOneLeasedEngineeringTask,
  HOSTED_ENGINEERING_WORKER_POLICY
} from "./hosted-engineering-worker.mjs";
import { createEngineeringTask, transitionEngineeringTask, attachEngineeringPlan, attachEngineeringProposal, recordEngineeringApproval, consumeEngineeringApproval } from "./engineering-orchestrator.mjs";

const workerId = "hosted-worker-01";
const taskId = "task-worker-0001";
const baseSha = "a".repeat(40);
const leaseToken = "11111111-1111-4111-8111-111111111111";
const workspace = {
  async createWorkspaceTask() { return { changedFiles: [] }; },
  async removeWorkspaceTask() { return { removed: true }; }
};
const runTests = async () => ({ passed: true });

function task(overrides = {}) {
  let snapshot = createEngineeringTask({
    taskId,
    objective: "Run a bounded hosted worker regression fixture.",
    requestedBy: "owner-123",
    repository: "Astrion-AGI/astrion-core",
    baseRef: "feat/astrion-racing-foundation",
    baseSha,
    createdAt: "2026-12-25T12:00:00.000Z"
  });
  snapshot = transitionEngineeringTask(snapshot, { to: "inspecting", actor: "worker", message: "Inspect.", at: "2026-12-25T12:00:01.000Z" });
  snapshot = transitionEngineeringTask(snapshot, { to: "planning", actor: "worker", message: "Plan.", at: "2026-12-25T12:00:02.000Z" });
  snapshot = attachEngineeringPlan(snapshot, [
    { id: "inspect", kind: "inspect", description: "Inspect the worker fixture." }
  ], { actor: "worker", at: "2026-12-25T12:00:03.000Z" });
  snapshot = attachEngineeringProposal(snapshot, {
    objective: "Create a harmless worker fixture.",
    files: [{ path: "evo/worker-fixture.mjs", operation: "create", content: "export const fixture = true;\\n" }]
  }, { actor: "worker", at: "2026-12-25T12:00:04.000Z" });
  snapshot = transitionEngineeringTask(snapshot, { to: "awaiting_approval", actor: "worker", message: "Ready for approval.", at: "2026-12-25T12:00:05.000Z" });
  snapshot = recordEngineeringApproval(snapshot, {
    approvedBy: "owner-123", taskHash: snapshot.proposalHash,
    expiresAt: Date.now() + 600_000, at: "2026-12-25T12:00:06.000Z"
  });
  snapshot = consumeEngineeringApproval(snapshot, { approvedBy: "owner-123", taskHash: snapshot.proposalHash });
  snapshot = transitionEngineeringTask(snapshot, { to: "executing", actor: "owner-123", message: "Approved exact proposal.", at: "2026-12-25T12:00:07.000Z" });
  return { ...snapshot, ...overrides };
}

function testingTask() {
  const snapshot = task();
  const branch = "evo/task-" + createHash("sha256").update(taskId).digest("hex").slice(0, 20);
  const suites = ["code-agent", "browser-agent"];
  const tests = suites.map(suite => ({
    suite, passed: true, sandboxVerified: true, sandboxed: true,
    testIdentity: "uid:65534", network: "loopback-only", output: ""
  }));
  return transitionEngineeringTask(snapshot, {
    to: "testing",
    actor: "worker",
    message: "Persist verified test checkpoint.",
    at: "2026-12-25T12:00:08.000Z",
    evidence: {
      repairAttempt: 0,
      testOutput: "",
      passedSuites: suites,
      hostedExecution: {
        status: "verified", testsPassed: true, sandboxVerified: true,
        baseRef: snapshot.baseRef, baseSha: snapshot.baseSha, branch,
        changedFiles: snapshot.proposal.files.map(file => file.path),
        tests, startedAt: "2026-12-25T12:00:08.000Z",
        completedAt: "2026-12-25T12:00:09.000Z",
        commitCreated: false, pullRequestCreated: false
      }
    }
  });
}

function harness({ snapshot = task(), claim = true, release = true, leaseHistoryComplete = true, leaseHistory = [{ event_type: "claimed", created_at: new Date().toISOString() }], taskEventHistoryComplete = true, taskEventHistory = snapshot.events } = {}) {
  const calls = { claim: 0, save: [], release: [], heartbeat: 0, heartbeatStop: 0, warnings: [], results: [] };
  const store = {
    async claimNext(id) {
      calls.claim++;
      assert.equal(id, workerId);
      return claim ? { task_id: snapshot.taskId, snapshot, revision: snapshot.revision, lease_owner: workerId, lease_token: leaseToken, lease_history: leaseHistory, lease_history_complete: leaseHistoryComplete, lease_history_count: leaseHistory.length } : null;
    },
    async get(id) {
      assert.equal(id, snapshot.taskId);
      return {
        task_event_history: taskEventHistory,
        task_event_history_complete: taskEventHistoryComplete,
        task_event_history_count: snapshot.revision + 1
      };
    },
    async save(next, expectedRevision, actor) {
      calls.save.push({ next, expectedRevision, actor });
      return { snapshot: next, revision: next.revision };
    },
    async release(id, owner, token) {
      calls.release.push({ id, owner, token });
      return release;
    }
  };
  return {
    calls, store,
    startHeartbeat({ taskId: id, workerId: owner, leaseToken: token, onLeaseLost }) {
      assert.equal(id, taskId);
      assert.equal(owner, workerId);
      assert.equal(token, leaseToken);
      calls.heartbeat++;
      return () => { calls.heartbeatStop++; };
    },
    onWarning(...args) { calls.warnings.push(args); },
    onResult(...args) { calls.results.push(args); }
  };
}

test("returns idle without starting heartbeat or releasing a nonexistent lease", async () => {
  const h = harness({ claim: false });
  const result = await processOneLeasedEngineeringTask({
    store: h.store, workerId, workspace, runTests, resolveBaseSha: async () => baseSha,
    startHeartbeat: h.startHeartbeat, onWarning: h.onWarning, onResult: h.onResult
  });
  assert.deepEqual(result, { processed: false });
  assert.equal(h.calls.heartbeat, 0);
  assert.equal(h.calls.release.length, 0);
});

test("processes one pinned task, records result and releases its lease", async () => {
  const h = harness();
  let resolvedRef = "";
  let executed = 0;
  const result = await processOneLeasedEngineeringTask({
    store: h.store, workerId, workspace, runTests,
    resolveBaseSha: async ref => { resolvedRef = ref; return baseSha; },
    startHeartbeat: h.startHeartbeat,
    executeTask: async args => {
      executed++;
      assert.equal(args.stored.snapshot.taskId, taskId);
      assert.equal(args.baseSha, baseSha);
      assert.notEqual(args.store, h.store);
      await args.store.save({ revision: args.stored.revision + 1 }, args.stored.revision);
      assert.equal(h.calls.save[0].actor.workerId, workerId);
      assert.equal(h.calls.save[0].actor.leaseToken, leaseToken);
      assert.equal(args.workspace.createWorkspaceTask instanceof Function, true);
      assert.notEqual(args.runTests, runTests);
      const testResult = await args.runTests({ taskId, suite: "code-agent" });
      assert.equal(testResult.passed, true);
      return { status: "ready_for_review" };
    },
    onWarning: h.onWarning, onResult: h.onResult
  });
  assert.equal(result.processed, true);
  assert.equal(result.status, "ready_for_review");
  assert.equal(result.leaseReleased, true);
  assert.equal(resolvedRef, "feat/astrion-racing-foundation");
  assert.equal(executed, 1);
  assert.equal(h.calls.heartbeat, 1);
  assert.equal(h.calls.heartbeatStop, 1);
  assert.deepEqual(h.calls.release, [{ id: taskId, owner: workerId, token: leaseToken }]);
  assert.deepEqual(h.calls.results, [[taskId, "ready_for_review"]]);
});

test("stops before resolving the base ref when the lease heartbeat is refused", async () => {
  const h = harness();
  let resolved = 0;
  let executed = 0;
  const startHeartbeat = ({ taskId: id, onLeaseLost }) => {
    assert.equal(id, taskId);
    h.calls.heartbeat++;
    onLeaseLost(new Error("lease expired"));
    return () => { h.calls.heartbeatStop++; };
  };
  await assert.rejects(processOneLeasedEngineeringTask({
    store: h.store, workerId, workspace, runTests,
    resolveBaseSha: async () => { resolved++; return baseSha; },
    startHeartbeat,
    executeTask: async () => { executed++; return { status: "ready_for_review" }; },
    onWarning: h.onWarning, onResult: h.onResult
  }), /lease expired/);
  assert.equal(resolved, 0);
  assert.equal(executed, 0);
  assert.equal(h.calls.heartbeatStop, 1);
  assert.equal(h.calls.release.length, 1);
  assert.equal(h.calls.warnings[0][0], "task_lease_lost");
});

test("recovers a testing task from persisted base evidence without fetching a branch", async () => {
  const snapshot = testingTask();
  const h = harness({ snapshot });
  let resolveCalls = 0;
  let executeBase = "";
  const result = await processOneLeasedEngineeringTask({
    store: h.store, workerId, workspace, runTests,
    resolveBaseSha: async () => { resolveCalls++; return "b".repeat(40); },
    startHeartbeat: h.startHeartbeat,
    executeTask: async args => { executeBase = args.baseSha; return { status: "ready_for_review" }; },
    onWarning: h.onWarning, onResult: h.onResult
  });
  assert.equal(result.status, "ready_for_review");
  assert.equal(resolveCalls, 0);
  assert.equal(executeBase, baseSha);
});

test("blocks an invalid repository or missing pinned SHA without invoking the executor", async () => {
  const snapshot = task({ repository: "attacker/other", baseSha: null });
  const h = harness({ snapshot });
  let executed = 0;
  const result = await processOneLeasedEngineeringTask({
    store: h.store, workerId, workspace, runTests, resolveBaseSha: async () => baseSha,
    executeTask: async () => { executed++; return { status: "ready_for_review" }; },
    onWarning: h.onWarning, onResult: h.onResult
  });
  assert.equal(result.status, "blocked");
  assert.equal(result.snapshot.state, "blocked");
  assert.equal(executed, 0);
  assert.equal(h.calls.save.length, 1);
  assert.equal(h.calls.save[0].actor.workerId, workerId);
  assert.equal(h.calls.release.length, 1);
  assert.equal(h.calls.heartbeat, 0);
});

test("fails closed when base-ref resolution fails and still releases the lease", async () => {
  const h = harness();
  let suppliedSha = "unexpected";
  const result = await processOneLeasedEngineeringTask({
    store: h.store, workerId, workspace, runTests,
    resolveBaseSha: async () => { throw new Error("branch unavailable"); },
    startHeartbeat: h.startHeartbeat,
    executeTask: async args => { suppliedSha = args.baseSha; return { status: "blocked" }; },
    onWarning: h.onWarning, onResult: h.onResult
  });
  assert.equal(suppliedSha, "");
  assert.equal(result.status, "blocked");
  assert.equal(result.leaseReleased, true);
  assert.equal(h.calls.heartbeatStop, 1);
  assert.equal(h.calls.warnings[0][0], "base_ref_resolution_failed");
});

test("always stops heartbeat and releases the lease when execution throws", async () => {
  const h = harness();
  await assert.rejects(processOneLeasedEngineeringTask({
    store: h.store, workerId, workspace, runTests,
    resolveBaseSha: async () => baseSha,
    startHeartbeat: h.startHeartbeat,
    executeTask: async () => { throw new Error("executor crash"); },
    onWarning: h.onWarning, onResult: h.onResult
  }), /executor crash/);
  assert.equal(h.calls.heartbeatStop, 1);
  assert.equal(h.calls.release.length, 1);
});

test("rejects a lease owned by another worker without releasing someone else's lease", async () => {
  const h = harness();
  const original = h.store.claimNext;
  h.store.claimNext = async () => ({ task_id: taskId, snapshot: task(), revision: 4, lease_owner: "other-worker" });
  await assert.rejects(processOneLeasedEngineeringTask({
    store: h.store, workerId, workspace, runTests, resolveBaseSha: async () => baseSha
  }), /inconsistent snapshot/);
  assert.equal(h.calls.release.length, 0);
  h.store.claimNext = original;
});

test("reports a refused lease release instead of claiming it succeeded", async () => {
  const h = harness({ release: false });
  const result = await processOneLeasedEngineeringTask({
    store: h.store, workerId, workspace, runTests,
    resolveBaseSha: async () => baseSha,
    startHeartbeat: h.startHeartbeat,
    executeTask: async () => ({ status: "ready_for_review" }),
    onWarning: h.onWarning, onResult: h.onResult
  });
  assert.equal(result.leaseReleased, false);
  assert.deepEqual(h.calls.warnings[0], ["task_lease_release_refused", taskId]);
});

test("blocks a pre-write task when the complete lease history is unavailable", async () => {
  const h = harness({ leaseHistoryComplete: false });
  let executed = 0;
  const result = await processOneLeasedEngineeringTask({
    store: h.store, workerId, workspace, runTests,
    resolveBaseSha: async () => baseSha,
    startHeartbeat: h.startHeartbeat,
    executeTask: async () => { executed++; return { status: "ready_for_review" }; },
    onWarning: h.onWarning, onResult: h.onResult
  });
  assert.equal(result.status, "blocked");
  assert.equal(result.recovery.reason, "lease_history_incomplete");
  assert.equal(executed, 0);
  assert.equal(h.calls.release.length, 1);
});


test("blocks recovery when the append-only task event ledger is incomplete", async () => {
  const h = harness({ taskEventHistoryComplete: false });
  let executed = 0;
  const result = await processOneLeasedEngineeringTask({
    store: h.store, workerId, workspace, runTests,
    resolveBaseSha: async () => baseSha,
    startHeartbeat: h.startHeartbeat,
    executeTask: async () => { executed++; return { status: "ready_for_review" }; },
    onWarning: h.onWarning, onResult: h.onResult
  });
  assert.equal(result.status, "blocked");
  assert.equal(result.recovery.reason, "task_event_history_incomplete");
  assert.equal(executed, 0);
  assert.equal(h.calls.release.length, 1);
});

test("blocks an ambiguous write interruption without invoking the executor", async () => {
  const snapshot = transitionEngineeringTask(task(), {
    to: "testing",
    actor: "worker",
    message: "Write boundary started but no test evidence was saved.",
    at: "2026-12-25T12:00:08.000Z",
    evidence: { hostedExecution: { status: "execution_started" } }
  });
  const h = harness({ snapshot });
  let executed = 0;
  const result = await processOneLeasedEngineeringTask({
    store: h.store, workerId, workspace, runTests,
    resolveBaseSha: async () => baseSha,
    startHeartbeat: h.startHeartbeat,
    executeTask: async () => { executed++; return { status: "ready_for_review" }; },
    onWarning: h.onWarning, onResult: h.onResult
  });
  assert.equal(result.status, "blocked");
  assert.equal(result.recovery.reason, "ambiguous_write_boundary");
  assert.equal(executed, 0);
  assert.equal(result.recovery.automaticWriteReplay, false);
});

test("still releases the lease when heartbeat cleanup and warning callbacks throw", async () => {
  const h = harness();
  const result = await processOneLeasedEngineeringTask({
    store: h.store, workerId, workspace, runTests,
    resolveBaseSha: async () => baseSha,
    startHeartbeat: () => () => { throw new Error("timer cleanup failed"); },
    executeTask: async () => ({ status: "ready_for_review" }),
    onWarning() { throw new Error("logger unavailable"); },
    onResult: h.onResult
  });
  assert.equal(result.status, "ready_for_review");
  assert.equal(result.leaseReleased, true);
  assert.deepEqual(h.calls.release, [{ id: taskId, owner: workerId, token: leaseToken }]);
});

test("warning callback failure cannot mask an execution error or prevent lease release", async () => {
  const h = harness();
  await assert.rejects(processOneLeasedEngineeringTask({
    store: h.store, workerId, workspace, runTests,
    resolveBaseSha: async () => baseSha,
    startHeartbeat: h.startHeartbeat,
    executeTask: async () => { throw new Error("executor failed"); },
    onWarning() { throw new Error("logger unavailable"); }
  }), /executor failed/);
  assert.equal(h.calls.release.length, 1);
});

test("publishes a one-task, Codespaces-independent worker contract", () => {
  assert.equal(HOSTED_ENGINEERING_WORKER_POLICY.maxTasksPerInvocation, 1);
  assert.equal(HOSTED_ENGINEERING_WORKER_POLICY.advancesNonWritingLifecycleStates, true);
  assert.equal(HOSTED_ENGINEERING_WORKER_POLICY.maxLifecycleClaims, 20);
  assert.equal(HOSTED_ENGINEERING_WORKER_POLICY.codeProposalRequiresExplicitZeroCostProviderConfirmation, true);
  assert.equal(HOSTED_ENGINEERING_WORKER_POLICY.usesCodespaces, false);
  assert.equal(HOSTED_ENGINEERING_WORKER_POLICY.startsBrowser, false);
  assert.equal(HOSTED_ENGINEERING_WORKER_POLICY.releasesLeaseInFinally, true);
  assert.equal(HOSTED_ENGINEERING_WORKER_POLICY.requiresPerClaimLeaseToken, true);
});

test("rejects a claim without a per-claim fencing token", async () => {
  const h = harness();
  h.store.claimNext = async () => ({
    task_id: taskId, snapshot: task(), revision: 4, lease_owner: workerId
  });
  await assert.rejects(processOneLeasedEngineeringTask({
    store: h.store, workerId, workspace, runTests, resolveBaseSha: async () => baseSha
  }), /inconsistent snapshot/);
  assert.equal(h.calls.release.length, 0);
});

test("passes the abort signal to read-only base-ref resolution", async () => {
  const h = harness();
  let receivedSignal;
  const result = await processOneLeasedEngineeringTask({
    store: h.store, workerId, workspace, runTests,
    resolveBaseSha: async (_ref, options) => { receivedSignal = options.signal; return baseSha; },
    startHeartbeat: h.startHeartbeat,
    executeTask: async () => ({ status: "ready_for_review" }),
    onWarning: h.onWarning, onResult: h.onResult
  });
  assert.equal(result.status, "ready_for_review");
  assert.equal(receivedSignal instanceof AbortSignal, true);
});

test("a lease release transport error does not mask the original execution failure", async () => {
  const h = harness();
  h.store.release = async () => { throw new Error("release transport failed"); };
  await assert.rejects(processOneLeasedEngineeringTask({
    store: h.store, workerId, workspace, runTests,
    resolveBaseSha: async () => baseSha,
    startHeartbeat: h.startHeartbeat,
    executeTask: async () => { throw new Error("original executor failure"); },
    onWarning: h.onWarning, onResult: h.onResult
  }), /original executor failure/);
  assert.equal(h.calls.warnings[0][0], "task_lease_release_failed");
});

test("advances a queued task through the lifecycle adapter under the exact fenced lease", async () => {
  const snapshot = createEngineeringTask({
    taskId,
    objective: "Advance a queued lifecycle task.",
    requestedBy: "owner-123",
    repository: "Astrion-AGI/astrion-core",
    baseRef: "feat/astrion-racing-foundation",
    baseSha,
    createdAt: "2026-12-25T12:00:00.000Z"
  });
  const h = harness({ snapshot, leaseHistory: [{ event_type: "lifecycle_claimed", created_at: new Date().toISOString() }] });
  let executionCalls = 0;
  let lifecycleCalls = 0;
  const result = await processOneLeasedEngineeringTask({
    store: h.store, workerId, workspace, runTests,
    resolveBaseSha: async () => baseSha,
    startHeartbeat: h.startHeartbeat,
    executeTask: async () => { executionCalls++; return { status: "ready_for_review" }; },
    advanceLifecycle: async args => {
      lifecycleCalls++;
      assert.equal(args.stored.snapshot.state, "queued");
      assert.equal(args.readStore, h.store);
      const next = transitionEngineeringTask(args.stored.snapshot, {
        to: "inspecting", actor: "evo-lifecycle", message: "Queued task accepted.", at: "2026-12-25T12:00:01.000Z"
      });
      const saved = await args.store.save(next, args.stored.revision);
      assert.equal(h.calls.save[0].actor.workerId, workerId);
      assert.equal(h.calls.save[0].actor.leaseToken, leaseToken);
      return { advanced: true, task: saved.snapshot, revision: saved.revision };
    },
    onWarning: h.onWarning, onResult: h.onResult
  });
  assert.equal(lifecycleCalls, 1);
  assert.equal(executionCalls, 0);
  assert.equal(result.status, "inspecting");
  assert.equal(result.lifecycle.advanced, true);
  assert.equal(result.leaseReleased, true);
  assert.equal(h.calls.release.length, 1);
});
