import test from "node:test";
import { createHash } from "node:crypto";
import assert from "node:assert/strict";
import { createEngineeringTask, transitionEngineeringTask, attachEngineeringPlan, attachEngineeringProposal, recordEngineeringApproval, consumeEngineeringApproval } from "./engineering-orchestrator.mjs";
import { assessEngineeringRecovery, ENGINEERING_RECOVERY_POLICY } from "./recovery-supervisor.mjs";

const owner = "owner-123";
const baseSha = "a".repeat(40);
const proposal = { objective: "Create a harmless recovery fixture.", files: [{ path: "evo/recovery-fixture.mjs", operation: "create", content: "export const fixture = true;\\n" }] };
const at = "2026-12-25T12:00:00.000Z";

function taskIn(state, overrides = {}) {
  let task = createEngineeringTask({
    taskId: "task-recovery-0001",
    objective: "Recover a bounded engineering task safely.",
    requestedBy: owner,
    repository: "Astrion-AGI/astrion-core",
    baseRef: "feat/astrion-racing-foundation",
    baseSha,
    createdAt: at
  });
  if (state === "queued") return { ...task, ...overrides };
  task = transitionEngineeringTask(task, { to: "inspecting", actor: "worker", message: "Inspect.", at });
  task = transitionEngineeringTask(task, { to: "planning", actor: "worker", message: "Plan.", at });
  if (state === "planning") return { ...task, ...overrides };
  task = attachEngineeringPlan(task, [{ id: "inspect", kind: "inspect", description: "Inspect the recovery fixture." }], { actor: "worker", at });
  task = attachEngineeringProposal(task, proposal, { actor: "worker", at });
  task = transitionEngineeringTask(task, { to: "awaiting_approval", actor: "worker", message: "Approval.", at });
  task = recordEngineeringApproval(task, {
    approvedBy: owner, taskHash: task.proposalHash, expiresAt: Date.now() + 600_000, at
  });
  if (state === "awaiting_approval") return { ...task, ...overrides };
  task = consumeEngineeringApproval(task, { approvedBy: owner, taskHash: task.proposalHash });
  task = transitionEngineeringTask(task, { to: "executing", actor: owner, message: "Execute.", at: "2026-12-25T12:02:00.000Z" });
  if (state === "executing") return { ...task, ...overrides };
  task = transitionEngineeringTask(task, { to: "testing", actor: "worker", message: "Write boundary entered.", at: "2026-12-25T12:03:00.000Z", evidence: { hostedExecution: { status: "execution_started" } } });
  return { ...task, ...overrides };
}

const expiredLease = { owner: null, expiresAt: "2026-12-25T11:59:00.000Z" };
const now = Date.parse("2026-12-25T12:05:00.000Z");
const claims = count => Array.from({ length: count }, (_, i) => ({
  event_type: "claimed", created_at: new Date(now - (count - i) * 1000).toISOString()
}));
const lifecycleClaims = count => Array.from({ length: count }, (_, i) => ({
  event_type: "lifecycle_claimed", created_at: new Date(now - (count - i) * 1000).toISOString()
}));

test("resumes only pre-write execution with an exact consumed approval and valid event chain", () => {
  const result = assessEngineeringRecovery({ task: taskIn("executing"), lease: expiredLease, leaseEvents: claims(1), leaseHistoryComplete: true, now });
  assert.equal(result.decision, "resume_prewrite_execution");
  assert.equal(result.automaticWriteReplay, false);
});

test("does not resume when approval is missing or mismatched", () => {
  const snapshot = taskIn("executing");
  snapshot.approvals[0].taskHash = "c".repeat(64);
  const result = assessEngineeringRecovery({ task: snapshot, lease: expiredLease, leaseEvents: claims(1), leaseHistoryComplete: true, now });
  assert.equal(result.decision, "owner_review");
  assert.equal(result.reason, "exact_approval_not_proven");
});

test("refuses recovery when the lease history is incomplete", () => {
  const result = assessEngineeringRecovery({
    task: taskIn("executing"), lease: expiredLease, leaseEvents: claims(1), now
  });
  assert.equal(result.decision, "owner_review");
  assert.equal(result.reason, "lease_history_incomplete");
});

test("waits when a lease is still active even if the task is recoverable", () => {
  const result = assessEngineeringRecovery({
    task: taskIn("executing"),
    lease: { owner: "worker-02", expiresAt: new Date(now + 60_000).toISOString() },
    now
  });
  assert.equal(result.decision, "wait");
  assert.equal(result.reason, "lease_still_active");
});

test("finalizes only checkpoints accepted by the hosted executor's integrity verifier", () => {
  const snapshot = taskIn("testing");
  const proposal = snapshot.proposal;
  const branch = "evo/task-" + createHash("sha256").update(snapshot.taskId).digest("hex").slice(0, 20);
  const suites = ["code-agent", "browser-agent"];
  const tests = suites.map(suite => ({
    suite, passed: true, sandboxVerified: true, sandboxed: true,
    testIdentity: "uid:65534", network: "loopback-only", output: ""
  }));
  snapshot.result = {
    repairAttempt: 0,
    testOutput: "",
    passedSuites: suites,
    hostedExecution: {
      status: "verified", testsPassed: true, sandboxVerified: true,
      baseRef: snapshot.baseRef, baseSha: snapshot.baseSha, branch,
      changedFiles: proposal.files.map(file => file.path),
      tests, startedAt: "2026-12-25T12:03:00.000Z",
      completedAt: "2026-12-25T12:04:00.000Z",
      commitCreated: false, pullRequestCreated: false
    }
  };
  const valid = assessEngineeringRecovery({ task: snapshot, lease: expiredLease, leaseEvents: claims(1), leaseHistoryComplete: true, now });
  assert.equal(valid.decision, "finalize_verified_checkpoint");

  const tampered = structuredClone(snapshot);
  tampered.result.hostedExecution.tests.pop();
  const untrusted = assessEngineeringRecovery({ task: tampered, lease: expiredLease, leaseEvents: claims(1), leaseHistoryComplete: true, now });
  assert.equal(untrusted.decision, "owner_review");
  assert.equal(untrusted.reason, "checkpoint_not_trusted");
});

test("blocks ambiguous write-boundary recovery instead of replaying the write", () => {
  const result = assessEngineeringRecovery({ task: taskIn("testing"), lease: expiredLease, leaseEvents: claims(1), leaseHistoryComplete: true, now });
  assert.equal(result.decision, "owner_review");
  assert.equal(result.reason, "ambiguous_write_boundary");
  assert.equal(result.automaticWriteReplay, false);
});

test("enforces bounded claims and exposes a compact attempt history", () => {
  const result = assessEngineeringRecovery({
    task: taskIn("executing"), lease: expiredLease, leaseEvents: claims(3), leaseHistoryComplete: true, now
  });
  assert.equal(result.decision, "owner_review");
  assert.equal(result.reason, "recovery_claim_limit_reached");
  assert.equal(result.attemptHistory.claimCount, 3);
  assert.equal(result.maxClaims, 3);
});

test("does not trust a ready-for-review state without independently verified checkpoint evidence", () => {
  const executing = taskIn("executing");
  const testing = transitionEngineeringTask(executing, {
    to: "testing", actor: "worker", message: "test", at,
    evidence: { hostedExecution: { status: "execution_started" } }
  });
  const ready = transitionEngineeringTask(testing, {
    to: "ready_for_review", actor: "worker", message: "passed", at
  });
  const result = assessEngineeringRecovery({ task: ready, now });
  assert.equal(result.decision, "owner_review");
  assert.equal(result.reason, "ready_checkpoint_not_trusted");
  assert.equal(result.automaticWriteReplay, false);
  const waiting = assessEngineeringRecovery({ task: taskIn("awaiting_approval"), now });
  assert.equal(waiting.decision, "wait_for_owner");
});

test("fails closed on corrupt event history or malformed recovery inputs", () => {
  const corrupt = taskIn("executing");
  corrupt.events[1].revision += 4;
  assert.equal(assessEngineeringRecovery({ task: corrupt, now }).decision, "stop");
  assert.equal(assessEngineeringRecovery({ task: taskIn("executing"), leaseEvents: Array(101).fill({ event_type: "claimed" }), now }).reason, "invalid_recovery_input");
});

test("stops recovery when the execution transition was not authorized by the requesting owner", () => {
  const snapshot = taskIn("executing");
  const executionEvent = snapshot.events.findLast(event => event.to === "executing");
  executionEvent.actor = "different-worker";
  const result = assessEngineeringRecovery({
    task: snapshot,
    lease: expiredLease,
    leaseEvents: claims(1),
    leaseHistoryComplete: true,
    now
  });
  assert.equal(result.decision, "stop");
  assert.equal(result.reason, "task_event_history_invalid:unauthorized_execution_actor");
  assert.equal(result.automaticWriteReplay, false);
});

test("accepts a complete durable event ledger beyond the compact snapshot window", () => {
  let snapshot = taskIn("testing");
  const ledger = [...snapshot.events];
  for (let index = 0; index < 220; index++) {
    snapshot = transitionEngineeringTask(snapshot, {
      to: "testing", actor: "worker", message: "Persisted test observation " + index, at
    });
    ledger.push(snapshot.events.at(-1));
  }
  assert.equal(snapshot.events.length, 200);
  assert.equal(ledger.length, snapshot.revision + 1);
  const result = assessEngineeringRecovery({
    task: { ...snapshot, events: ledger },
    lease: expiredLease,
    leaseEvents: claims(1),
    leaseHistoryComplete: true,
    taskEventHistoryComplete: true,
    now
  });
  assert.equal(result.decision, "owner_review");
  assert.equal(result.reason, "ambiguous_write_boundary");
});

test("stops when the append-only event ledger cannot be proven complete", () => {
  const result = assessEngineeringRecovery({
    task: taskIn("executing"),
    lease: expiredLease,
    leaseEvents: claims(1),
    leaseHistoryComplete: true,
    taskEventHistoryComplete: false,
    now
  });
  assert.equal(result.decision, "stop");
  assert.equal(result.reason, "task_event_history_incomplete");
});

test("stops recovery when the persisted task event window is truncated", () => {
  const snapshot = taskIn("executing");
  snapshot.events = snapshot.events.slice(1);
  const result = assessEngineeringRecovery({
    task: snapshot,
    lease: expiredLease,
    leaseEvents: claims(1),
    leaseHistoryComplete: true,
    now
  });
  assert.equal(result.decision, "stop");
  assert.equal(result.reason, "task_event_history_truncated");
  assert.equal(result.automaticWriteReplay, false);
});

test("publishes explicit no-write-replay and independent-checkpoint invariants", () => {
  assert.equal(ENGINEERING_RECOVERY_POLICY.autoReplayWrites, false);
  assert.equal(ENGINEERING_RECOVERY_POLICY.requiresIndependentCheckpointValidation, true);
  assert.equal(ENGINEERING_RECOVERY_POLICY.maxClaims, 3);
});

test("permits bounded claims for queued and planning lifecycle states", () => {
  for (const state of ["queued", "planning"]) {
    const result = assessEngineeringRecovery({
      task: taskIn(state),
      lease: expiredLease,
      leaseEvents: lifecycleClaims(1),
      leaseHistoryComplete: true,
      now
    });
    assert.equal(result.decision, "resume_lifecycle");
    assert.equal(result.automaticWriteReplay, false);
  }
});

test("fails closed on incomplete or exhausted lifecycle lease history", () => {
  const task = taskIn("queued");
  const incomplete = assessEngineeringRecovery({
    task, lease: expiredLease, leaseEvents: lifecycleClaims(1),
    leaseHistoryComplete: false, now
  });
  assert.equal(incomplete.decision, "owner_review");
  assert.equal(incomplete.reason, "lease_history_incomplete");
  const exhausted = assessEngineeringRecovery({
    task, lease: expiredLease, leaseEvents: lifecycleClaims(20),
    leaseHistoryComplete: true, now
  });
  assert.equal(exhausted.decision, "owner_review");
  assert.equal(exhausted.reason, "lifecycle_claim_limit_reached");
});

test("lifecycle claims do not consume the separate three-claim execution recovery budget", () => {
  const result = assessEngineeringRecovery({
    task: taskIn("executing"),
    lease: expiredLease,
    leaseEvents: [...claims(1), ...lifecycleClaims(15)],
    leaseHistoryComplete: true,
    now
  });
  assert.equal(result.decision, "resume_prewrite_execution");
  assert.equal(result.attemptHistory.claimCount, 1);
  assert.equal(result.attemptHistory.lifecycleClaimCount, 15);
});
