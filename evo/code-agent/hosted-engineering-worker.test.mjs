import test from "node:test";
import assert from "node:assert/strict";
import {
  processOneLeasedEngineeringTask,
  HOSTED_ENGINEERING_WORKER_POLICY
} from "./hosted-engineering-worker.mjs";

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
  return {
    schemaVersion: 1,
    taskId,
    repository: "Astrion-AGI/astrion-core",
    baseRef: "feat/astrion-racing-foundation",
    baseSha,
    state: "executing",
    revision: 4,
    result: null,
    events: [],
    ...overrides
  };
}

function harness({ snapshot = task(), claim = true, release = true, assessRecovery } = {}) {
  const calls = { claim: 0, save: [], release: [], heartbeat: 0, heartbeatStop: 0, warnings: [], results: [] };
  const store = {
    async claimNext(id) {
      calls.claim++;
      assert.equal(id, workerId);
      return claim ? { task_id: snapshot.taskId, snapshot, revision: snapshot.revision, lease_owner: workerId, lease_token: leaseToken } : null;
    },
    async save(next, expectedRevision, actor) {
      calls.save.push({ next, expectedRevision, actor });
      return { snapshot: next, revision: next.revision };
    },
    async getLeaseHistory() { return { complete: true, events: [{ event_type: "claimed", created_at: new Date().toISOString() }] }; },
    async release(id, owner, token) {
      calls.release.push({ id, owner, token });
      return release;
    }
  };
  return {
    calls, store,
    assessRecovery: assessRecovery || (value => ({
      decision: value.task.state === "testing" ? "finalize_verified_checkpoint" : "resume_prewrite_execution"
    })),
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

test("blocks INFERNO R work before workspace writes when the canonical CONTINUUM ledger is unavailable", async () => {
  const snapshot = task({ objective: "Build ASTRION INFERNO R through VILFORGE." });
  const h = harness({ snapshot });
  let executed = 0;
  const result = await processOneLeasedEngineeringTask({
    store: h.store, assessRecovery: h.assessRecovery, workerId, workspace, runTests, resolveBaseSha: async () => baseSha,
    missionStore: { async probe() { return false; } },
    executeTask: async () => { executed++; return { status: "ready_for_review" }; },
    startHeartbeat: h.startHeartbeat,
    onWarning: h.onWarning, onResult: h.onResult
  });
  assert.equal(result.status, "blocked");
  assert.equal(result.blockedBy, "vilforge_continuum_mission_store");
  assert.equal(result.snapshot.state, "blocked");
  assert.equal(executed, 0);
  assert.equal(h.calls.save.length, 1);
  assert.equal(h.calls.release.length, 1);
});

test("passes the canonical CONTINUUM store into approved INFERNO R execution", async () => {
  const snapshot = task({ objective: "Build ASTRION INFERNO R through VILFORGE." });
  const h = harness({ snapshot });
  const missionStore = { async probe() { return true; } };
  let received = false;
  const result = await processOneLeasedEngineeringTask({
    store: h.store, assessRecovery: h.assessRecovery, workerId, workspace, runTests, resolveBaseSha: async () => baseSha,
    missionStore,
    executeTask: async args => {
      received = args.store.missionStore === missionStore;
      return { status: "ready_for_review" };
    },
    startHeartbeat: h.startHeartbeat,
    onWarning: h.onWarning, onResult: h.onResult
  });
  assert.equal(result.status, "ready_for_review");
  assert.equal(received, true);
  assert.equal(result.leaseReleased, true);
});

test("returns idle without starting heartbeat or releasing a nonexistent lease", async () => {
  const h = harness({ claim: false });
  const result = await processOneLeasedEngineeringTask({
    store: h.store, assessRecovery: h.assessRecovery, workerId, workspace, runTests, resolveBaseSha: async () => baseSha,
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
    store: h.store, assessRecovery: h.assessRecovery, workerId, workspace, runTests,
    resolveBaseSha: async ref => { resolvedRef = ref; return baseSha; },
    startHeartbeat: h.startHeartbeat,
    executeTask: async args => {
      executed++;
      assert.equal(args.stored.snapshot.taskId, taskId);
      assert.equal(args.baseSha, baseSha);
      assert.notEqual(args.store, h.store);
      await args.store.save({ revision: 5 }, 4);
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
    store: h.store, assessRecovery: h.assessRecovery, workerId, workspace, runTests,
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
  const snapshot = task({
    state: "testing",
    result: { hostedExecution: { baseSha, testsPassed: true, tests: [{ suite: "code-agent", passed: true }] } }
  });
  const h = harness({ snapshot });
  let resolveCalls = 0;
  let executeBase = "";
  const result = await processOneLeasedEngineeringTask({
    store: h.store, assessRecovery: h.assessRecovery, workerId, workspace, runTests,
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
    store: h.store, assessRecovery: h.assessRecovery, workerId, workspace, runTests, resolveBaseSha: async () => baseSha,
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
    store: h.store, assessRecovery: h.assessRecovery, workerId, workspace, runTests,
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
    store: h.store, assessRecovery: h.assessRecovery, workerId, workspace, runTests,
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
    store: h.store, assessRecovery: h.assessRecovery, workerId, workspace, runTests, resolveBaseSha: async () => baseSha
  }), /inconsistent snapshot/);
  assert.equal(h.calls.release.length, 0);
  h.store.claimNext = original;
});

test("reports a refused lease release instead of claiming it succeeded", async () => {
  const h = harness({ release: false });
  const result = await processOneLeasedEngineeringTask({
    store: h.store, assessRecovery: h.assessRecovery, workerId, workspace, runTests,
    resolveBaseSha: async () => baseSha,
    startHeartbeat: h.startHeartbeat,
    executeTask: async () => ({ status: "ready_for_review" }),
    onWarning: h.onWarning, onResult: h.onResult
  });
  assert.equal(result.leaseReleased, false);
  assert.deepEqual(h.calls.warnings[0], ["task_lease_release_refused", taskId]);
});


test("blocks recovery for owner review without invoking the executor", async () => {
  const h = harness({ assessRecovery: () => ({
    decision: "owner_review", reason: "ambiguous_write_boundary",
    ownerMessage: "The previous write boundary cannot be verified."
  }) });
  let executed = 0;
  const result = await processOneLeasedEngineeringTask({
    store: h.store, assessRecovery: h.assessRecovery, workerId, workspace, runTests,
    resolveBaseSha: async () => baseSha,
    executeTask: async () => { executed++; return { status: "ready_for_review" }; },
    onWarning: h.onWarning, onResult: h.onResult
  });
  assert.equal(result.status, "blocked");
  assert.equal(result.snapshot.state, "blocked");
  assert.equal(executed, 0);
  assert.equal(h.calls.save.length, 1);
  assert.equal(h.calls.release.length, 1);
});


test("quarantines an unverifiable event chain and preserves prior task evidence", async () => {
  const snapshot = task({ result: { priorEvidence: { checkpoint: "keep" } } });
  const h = harness({
    snapshot,
    assessRecovery: () => ({
      decision: "stop", reason: "task_event_history_invalid",
      ownerMessage: "Persisted task event history is invalid."
    })
  });
  let executed = 0;
  const result = await processOneLeasedEngineeringTask({
    store: h.store, assessRecovery: h.assessRecovery, workerId, workspace, runTests,
    resolveBaseSha: async () => baseSha,
    executeTask: async () => { executed++; return { status: "ready_for_review" }; },
    onWarning: h.onWarning, onResult: h.onResult
  });
  assert.equal(result.status, "blocked");
  assert.equal(result.snapshot.state, "blocked");
  assert.deepEqual(result.snapshot.result.priorEvidence, { checkpoint: "keep" });
  assert.equal(result.snapshot.result.recovery.reason, "task_event_history_invalid");
  assert.equal(executed, 0);
  assert.equal(h.calls.release.length, 1);
});

test("publishes a one-task, Codespaces-independent worker contract", () => {
  assert.equal(HOSTED_ENGINEERING_WORKER_POLICY.maxTasksPerInvocation, 1);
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
    store: h.store, assessRecovery: h.assessRecovery, workerId, workspace, runTests, resolveBaseSha: async () => baseSha
  }), /inconsistent snapshot/);
  assert.equal(h.calls.release.length, 0);
});

test("passes the abort signal to read-only base-ref resolution", async () => {
  const h = harness();
  let receivedSignal;
  const result = await processOneLeasedEngineeringTask({
    store: h.store, assessRecovery: h.assessRecovery, workerId, workspace, runTests,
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
    store: h.store, assessRecovery: h.assessRecovery, workerId, workspace, runTests,
    resolveBaseSha: async () => baseSha,
    startHeartbeat: h.startHeartbeat,
    executeTask: async () => { throw new Error("original executor failure"); },
    onWarning: h.onWarning, onResult: h.onResult
  }), /original executor failure/);
  assert.equal(h.calls.warnings[0][0], "task_lease_release_failed");
});
