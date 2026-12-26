import test from "node:test";
import assert from "node:assert/strict";
import { SentryEvidenceRegistry } from "../reliability/evidence-registry.mjs";
import { SentryFailureMemory } from "../reliability/failure-memory.mjs";
import {
  createEngineeringTask, validateEngineeringPlan, attachEngineeringPlan, attachEngineeringProposal, assertEngineeringWorkspaceApply,
  transitionEngineeringTask, failEngineeringTask, recordEngineeringApproval, consumeEngineeringApproval,
  getEngineeringTaskCapabilities, recordEngineeringFailure, recordEngineeringEvidence, ENGINEERING_ORCHESTRATOR_POLICY
} from "./engineering-orchestrator.mjs";

const owner = "owner-123";
const taskId = "task-operator-0001";
const at = "2026-12-23T12:00:00.000Z";
const plan = [
  { id: "inspect", kind: "inspect", description: "Inspect repository status and relevant source files." },
  { id: "generate", kind: "code_generate", description: "Generate a bounded implementation proposal." },
  { id: "test", kind: "test", description: "Run the approved test suites." }
];
const proposal = { objective: "Implement a safe operator foundation.", files: [
  { path: "evo/code-agent/operator-example.mjs", operation: "create", content: "export const operatorReady = true;\\n" }
] };

function planningTask() {
  let task = createEngineeringTask({ taskId, objective: "Build supervised Codespace engineering orchestration.", requestedBy: owner, repository: "Astrion-AGI/astrion-core", baseRef: "feat/evo-workspace-agent-runtime", createdAt: at });
  task = transitionEngineeringTask(task, { to: "inspecting", actor: "worker", message: "Repository inspection started.", at });
  task = transitionEngineeringTask(task, { to: "planning", actor: "worker", message: "Inspection completed; planning implementation.", at });
  return task;
}

test("creates a serializable owner-scoped task with an auditable initial event", () => {
  const task = createEngineeringTask({ taskId, objective: "Build an operator.", requestedBy: owner, repository: "Astrion-AGI/astrion-core", baseRef: "main", createdAt: at });
  assert.equal(task.state, "queued");
  assert.equal(task.revision, 0);
  assert.equal(JSON.parse(JSON.stringify(task)).taskId, taskId);
  assert.equal(task.events[0].actor, "owner");
});

test("rejects unsafe identifiers, refs and malformed objectives", () => {
  assert.throws(() => createEngineeringTask({ taskId: "../oops", objective: "x", requestedBy: owner, repository: "a/b", baseRef: "main" }), /task ID/);
  assert.throws(() => createEngineeringTask({ taskId, objective: "x", requestedBy: owner, repository: "a/b", baseRef: "../main" }), /unsafe/);
  assert.throws(() => createEngineeringTask({ taskId, objective: " ", requestedBy: owner, repository: "a/b", baseRef: "main" }), /Objective/);
});

test("validates bounded plans and forces owner approval on code-writing steps", () => {
  assert.equal(validateEngineeringPlan(plan).length, 3);
  assert.throws(() => validateEngineeringPlan([{ id: "write", kind: "code_generate", description: "Write code", requiresApproval: false }]), /must require owner approval/);
  assert.throws(() => validateEngineeringPlan([{ id: "push", kind: "push", description: "Push branch" }]), /Unsupported/);
  assert.throws(() => validateEngineeringPlan([]), /1–20/);
});

test("requires a valid plan before requesting owner approval", () => {
  let task = planningTask();
  task = attachEngineeringPlan(task, plan, { actor: "worker", at });
  task = attachEngineeringProposal(task, proposal, { actor: "worker", at });
  assert.equal(task.plan[1].requiresApproval, true);
  assert.equal(task.plan[0].requiresApproval, false);
  task = transitionEngineeringTask(task, { to: "awaiting_approval", actor: "worker", message: "Plan ready for owner review.", at });
  assert.equal(getEngineeringTaskCapabilities(task).canRequestApproval, false);
  assert.equal(getEngineeringTaskCapabilities(task).canExecuteCode, false);
});

test("only the requesting owner can approve and approvals bind to exact proposal", () => {
  let task = planningTask();
  task = attachEngineeringPlan(task, plan, { actor: "worker", at });
  task = attachEngineeringProposal(task, proposal, { actor: "worker", at });
  task = transitionEngineeringTask(task, { to: "awaiting_approval", actor: "worker", message: "Ready for approval.", at });
  const hash = task.proposalHash;
  assert.throws(() => recordEngineeringApproval(task, { approvedBy: "other-user", taskHash: hash, expiresAt: Date.now() + 60_000, at }), /Only the requesting owner/);
  task = recordEngineeringApproval(task, { approvedBy: owner, taskHash: task.proposalHash, expiresAt: Date.now() + 60_000, at });
  assert.equal(getEngineeringTaskCapabilities(task).canExecuteCode, true);
  assert.throws(() => consumeEngineeringApproval(task, { approvedBy: owner, taskHash: "b".repeat(64) }), /exact current proposal hash/);
  const changedProposal = { ...task, proposalHash: "b".repeat(64) };
  assert.throws(() => consumeEngineeringApproval(changedProposal, { approvedBy: owner, taskHash: hash }), /exact current proposal hash/);
  assert.equal(getEngineeringTaskCapabilities(changedProposal).canExecuteCode, false);
  assert.throws(() => consumeEngineeringApproval(task, { approvedBy: "other-owner", taskHash: hash }), /Only the requesting owner/);
  assert.throws(() => consumeEngineeringApproval({ ...task, state: "planning" }, { approvedBy: owner, taskHash: hash }), /awaiting approval/);
  const expired = { ...task, approvals: task.approvals.map(item => ({ ...item, expiresAt: Date.now() - 1 })) };
  assert.equal(getEngineeringTaskCapabilities(expired).canExecuteCode, false);
  assert.throws(() => consumeEngineeringApproval(expired, { approvedBy: owner, taskHash: hash }), /No valid unconsumed approval/);
  assert.throws(() => transitionEngineeringTask(changedProposal, { to: "executing", actor: owner, message: "Stale approval must not execute." }), /consumed/);
  const consumed = consumeEngineeringApproval(task, { approvedBy: owner, taskHash: hash });
  assert.equal(consumed.approvals[0].consumed, true);
  assert.equal(getEngineeringTaskCapabilities(consumed).canExecuteCode, false);
});

test("execution transition requires the requesting owner's exact approval", () => {
  let task = planningTask();
  task = attachEngineeringPlan(task, plan, { actor: "worker", at });
  task = attachEngineeringProposal(task, proposal, { actor: "worker", at });
  task = transitionEngineeringTask(task, { to: "awaiting_approval", actor: "worker", message: "Ready.", at });
  assert.throws(() => transitionEngineeringTask(task, { to: "executing", actor: "worker", message: "Execute.", at }), /Only the requesting owner/);
  task = recordEngineeringApproval(task, { approvedBy: owner, taskHash: task.proposalHash, expiresAt: Date.now() + 60_000, at });
  assert.throws(() => transitionEngineeringTask(task, { to: "executing", actor: owner, message: "Approval must be consumed first.", at }), /consumed/);
  task = consumeEngineeringApproval(task, { approvedBy: owner, taskHash: task.proposalHash });
  task = transitionEngineeringTask(task, { to: "executing", actor: owner, message: "Owner approved execution.", at });
  assert.equal(task.state, "executing");
});

test("prevents illegal state changes and protects terminal tasks", () => {
  const task = createEngineeringTask({ taskId, objective: "x", requestedBy: owner, repository: "a/b", baseRef: "main", createdAt: at });
  assert.throws(() => transitionEngineeringTask(task, { to: "executing", actor: owner, message: "Skip safety." }), /Illegal/);
  const done = transitionEngineeringTask(transitionEngineeringTask(task, { to: "inspecting", actor: "worker", message: "Inspect." }), { to: "failed", actor: "worker", message: "Failure." });
  assert.throws(() => transitionEngineeringTask(done, { to: "executing", actor: owner, message: "Resume." }), /Illegal/);
});

test("keeps external repository operations unavailable to the autonomous worker", () => {
  const task = createEngineeringTask({ taskId, objective: "x", requestedBy: owner, repository: "a/b", baseRef: "main", createdAt: at });
  const capabilities = getEngineeringTaskCapabilities(task);
  assert.equal(capabilities.mayCommit, false);
  assert.equal(capabilities.mayPush, false);
  assert.equal(capabilities.mayCreatePullRequest, false);
  assert.equal(capabilities.mayMerge, false);
  assert.equal(capabilities.mayDeploy, false);
  assert.ok(ENGINEERING_ORCHESTRATOR_POLICY.externalOperations.includes("push"));
});

test("stores bounded repair attempts with the exact proposal and rejects attempts beyond the limit", () => {
  let task = planningTask();
  task = attachEngineeringPlan(task, plan, { actor: "worker", at });
  task = attachEngineeringProposal(task, proposal, { actor: "worker", at, repairAttempt: 2 });
  assert.equal(task.result.repairAttempt, 2);
  assert.match(task.proposalHash, /^[a-f0-9]{64}$/);
  assert.throws(() => attachEngineeringProposal(task, proposal, { actor: "worker", at, repairAttempt: 3 }), /between zero and two/);
});

test("reliability gate blocks review completion without verifiable artifact and checks", () => {
  let task = planningTask();
  task = attachEngineeringPlan(task, plan, { actor: "worker", at });
  task = attachEngineeringProposal(task, proposal, { actor: "worker", at });
  task = transitionEngineeringTask(task, { to: "awaiting_approval", actor: "worker", message: "Ready.", at });
  task = recordEngineeringApproval(task, { approvedBy: owner, taskHash: task.proposalHash, expiresAt: Date.now() + 60_000, at });
  task = consumeEngineeringApproval(task, { approvedBy: owner, taskHash: task.proposalHash });
  task = transitionEngineeringTask(task, { to: "executing", actor: owner, message: "Approved.", at });
  task = transitionEngineeringTask(task, { to: "testing", actor: "worker", message: "Tests started.", at });
  const evidence = { artifactRef: "artifact:task-operator-0001", checkRefs: ["ci:task-operator-0001"] };
  assert.throws(() => transitionEngineeringTask(task, {
    to: "ready_for_review", actor: "worker", message: "All done.", evidence, at
  }), /host evidence registry required/);
  const failedRegistry = new SentryEvidenceRegistry();
  failedRegistry.recordArtifact({ ref: evidence.artifactRef, artifactType: "engineering task", verifiedByHost: true });
  failedRegistry.recordCiRun({ ref: evidence.checkRefs[0], workflow: "engineering tests", conclusion: "failure" });
  assert.throws(() => transitionEngineeringTask(task, {
    to: "ready_for_review", actor: "worker", message: "Tests passed.", evidence, evidenceRegistry: failedRegistry, at
  }), /FALSE_COMPLETION/);
  const registry = new SentryEvidenceRegistry();
  registry.recordArtifact({ ref: evidence.artifactRef, artifactType: "engineering task", verifiedByHost: true });
  registry.recordCiRun({ ref: evidence.checkRefs[0], workflow: "engineering tests", conclusion: "success" });
  const completed = transitionEngineeringTask(task, {
    to: "ready_for_review", actor: "worker", message: "Implementation verified.",
    evidence, evidenceRegistry: registry, at
  });
  assert.equal(completed.state, "ready_for_review");
  assert.equal(completed.result.artifactRef, evidence.artifactRef);
  assert.equal(completed.result.sentryEvaluation.decision, "accept");
});


test("persists host-verified failed strategies and blocks the same strategy in later proposals", () => {
  let task = planningTask();
  const first = new SentryEvidenceRegistry();
  first.recordTestResult({ ref: "test:failure-1", testName: "provider timeout", status: "failed" });
  task = recordEngineeringFailure(task, {
    strategy: "retry the same provider", failureCode: "TIMEOUT", summary: "The provider timed out.",
    evidenceRefs: ["test:failure-1"], evidenceRegistry: first, actor: "host", at
  });
  const second = new SentryEvidenceRegistry();
  second.recordCiRun({ ref: "ci:failure-2", workflow: "provider retry check", conclusion: "failure" });
  task = recordEngineeringFailure(task, {
    strategy: "retry the same provider", failureCode: "TIMEOUT", summary: "The provider timed out again.",
    evidenceRefs: ["ci:failure-2"], evidenceRegistry: second, actor: "host", at
  });
  assert.equal(task.sentryFailureEvents.length, 2);
  assert.equal(task.sentryEvidence.length, 2);
  assert.throws(() => attachEngineeringProposal(task, proposal, { actor: "worker", at }), /proposed strategy is required/);
  assert.throws(() => attachEngineeringProposal(task, proposal, { actor: "worker", at, proposedStrategy: "Retry the same provider" }), /REPEATED_FAILED_STRATEGY/);
  const alternate = attachEngineeringProposal(task, proposal, { actor: "worker", at, proposedStrategy: "use a different provider" });
  assert.equal(alternate.state, "planning");
});

test("refuses to store engineering failures without trusted failed execution evidence", () => {
  const task = planningTask();
  const registry = new SentryEvidenceRegistry();
  registry.recordTestResult({ ref: "test:passed", testName: "provider check", status: "success" });
  assert.throws(() => recordEngineeringFailure(task, {
    strategy: "retry provider", failureCode: "TIMEOUT", summary: "It failed.",
    evidenceRefs: ["test:passed"], evidenceRegistry: registry, actor: "host", at
  }), /trusted, observed failed execution results/);
});
test("failed-task transition atomically records trusted failure history", () => {
  const task = planningTask();
  const registry = new SentryEvidenceRegistry();
  registry.recordCheckResult({ ref: "check:failed-task", checkName: "implementation validation", status: "failed" });
  const failed = failEngineeringTask(task, {
    strategy: "reuse the failing implementation", failureCode: "VALIDATION_FAILED",
    summary: "Implementation validation failed.", evidenceRefs: ["check:failed-task"],
    evidenceRegistry: registry, actor: "host", message: "Validation failed.", at
  });
  assert.equal(failed.state, "failed");
  assert.equal(failed.sentryFailureEvents.length, 1);
  assert.equal(failed.sentryEvidence[0].outcome, "failed");
});
test("persists complete trusted evidence so the host can restore the completion gate", () => {
  let task = planningTask();
  const registry = new SentryEvidenceRegistry();
  registry.recordArtifact({ ref: "artifact:persisted-task", artifactType: "approved engineering workspace", verifiedByHost: true });
  registry.recordTestResult({ ref: "test:persisted-task", testName: "engineering regression suite", status: "success" });
  task = recordEngineeringEvidence(task, { evidenceRegistry: registry, actor: "host", at });
  assert.equal(task.sentryEvidence.length, 2);
  assert.ok(task.sentryEvidence.every(item => item.observer && item.recordedAt));
  const restored = SentryEvidenceRegistry.restore({ records: task.sentryEvidence, verifiedByHost: true });
  task = attachEngineeringPlan(task, plan, { actor: "worker", at });
  task = attachEngineeringProposal(task, proposal, { actor: "worker", at });
  task = transitionEngineeringTask(task, { to: "awaiting_approval", actor: "worker", message: "Ready.", at });
  task = recordEngineeringApproval(task, { approvedBy: owner, taskHash: task.proposalHash, expiresAt: Date.now() + 60_000, at });
  task = consumeEngineeringApproval(task, { approvedBy: owner, taskHash: task.proposalHash });
  task = transitionEngineeringTask(task, { to: "executing", actor: owner, message: "Approved.", at });
  task = transitionEngineeringTask(task, { to: "testing", actor: "worker", message: "Tests started.", at });
  const completed = transitionEngineeringTask(task, {
    to: "ready_for_review", actor: "worker", message: "Verified.",
    evidence: { artifactRef: "artifact:persisted-task", checkRefs: ["test:persisted-task"] },
    evidenceRegistry: restored, at
  });
  assert.equal(completed.result.sentryEvaluation.decision, "accept");
});

test("a successful host-run engineering test corrects one prior failed strategy occurrence", () => {
  const task = planningTask();
  const failed = new SentryEvidenceRegistry();
  failed.recordTestResult({ ref: "test:repair-failed", testName: "workspace regression suite", status: "failed" });
  const withFailure = recordEngineeringFailure(task, {
    strategy: "repair:replace parser",
    failureCode: "WORKSPACE_TEST_FAILED",
    summary: "The host-run regression suite failed.",
    evidenceRefs: ["test:repair-failed"],
    evidenceRegistry: failed,
    actor: "host",
    at
  });
  const passed = new SentryEvidenceRegistry();
  passed.recordTestResult({ ref: "test:repair-passed", testName: "workspace regression suite", status: "success" });
  const corrected = recordEngineeringEvidence(withFailure, {
    evidenceRegistry: passed,
    strategy: "repair:replace parser",
    correctionEvidenceRefs: ["test:repair-passed"],
    actor: "host",
    at
  });
  const memory = SentryFailureMemory.restore({
    events: corrected.sentryFailureEvents,
    trustedEvidence: corrected.sentryEvidence,
    verifiedByHost: true
  });
  const [lesson] = memory.findRepeatedStrategy("repair:replace parser");
  assert.equal(lesson.occurrenceCount, 1);
  assert.equal(lesson.correctionCount, 1);
  assert.ok(lesson.correctionEvidenceRefs.includes("test:repair-passed"));
});


test("end-to-end SENTRY lifecycle persists artifact and test evidence before review-ready completion", () => {
  let task = createEngineeringTask({
    taskId: "task-sentry-e2e-01", objective: "Exercise the complete supervised engineering lifecycle.",
    requestedBy: owner, repository: "Astrion-AGI/astrion-core", baseRef: "main", createdAt: at
  });
  task = transitionEngineeringTask(task, { to: "inspecting", actor: "worker", message: "Inspection started.", at });
  task = transitionEngineeringTask(task, { to: "planning", actor: "worker", message: "Inspection complete.", at });
  task = attachEngineeringPlan(task, plan, { actor: "worker", at });
  task = attachEngineeringProposal(task, proposal, { actor: "worker", at, proposedStrategy: "implement:bounded-supervised-change" });
  task = transitionEngineeringTask(task, { to: "awaiting_approval", actor: "worker", message: "Exact proposal ready for owner review.", at });

  assert.throws(() => transitionEngineeringTask(task, {
    to: "executing", actor: owner, message: "Attempt without approval.", at
  }), /consumed/);

  task = recordEngineeringApproval(task, {
    approvedBy: owner, taskHash: task.proposalHash, expiresAt: Date.now() + 60_000, at
  });
  task = consumeEngineeringApproval(task, { approvedBy: owner, taskHash: task.proposalHash });
  task = transitionEngineeringTask(task, { to: "executing", actor: owner, message: "Owner approved exact proposal.", at });
  task = transitionEngineeringTask(task, { to: "testing", actor: "worker", message: "Host tests started.", at });

  const hostEvidence = new SentryEvidenceRegistry();
  hostEvidence.recordArtifact({
    ref: "artifact:sentry-e2e-01", artifactType: "isolated engineering workspace result", verifiedByHost: true
  });
  hostEvidence.recordTestResult({
    ref: "test:sentry-e2e-01", testName: "end-to-end engineering regression", status: "success"
  });
  task = recordEngineeringEvidence(task, { evidenceRegistry: hostEvidence, actor: "worker", at });

  const persistedEvidence = SentryEvidenceRegistry.restore({
    records: task.sentryEvidence, verifiedByHost: true
  });
  const completed = transitionEngineeringTask(task, {
    to: "ready_for_review", actor: "worker", message: "Host artifact and regression evidence verified.",
    evidence: { artifactRef: "artifact:sentry-e2e-01", checkRefs: ["test:sentry-e2e-01"] },
    evidenceRegistry: persistedEvidence, at
  });

  assert.equal(completed.state, "ready_for_review");
  assert.equal(completed.result.sentryEvaluation.decision, "accept");
  assert.deepEqual(completed.sentryEvidence.map(item => item.ref).sort(), [
    "artifact:sentry-e2e-01", "test:sentry-e2e-01"
  ]);
  assert.equal(getEngineeringTaskCapabilities(completed).mayCommit, false);
  assert.equal(getEngineeringTaskCapabilities(completed).mayMerge, false);
  assert.equal(getEngineeringTaskCapabilities(completed).mayDeploy, false);
});


test("rechecks exact owner approval at the actual workspace-write boundary", () => {
  let task = planningTask();
  task = attachEngineeringPlan(task, plan, { actor: "worker", at });
  task = attachEngineeringProposal(task, proposal, { actor: "worker", at, proposedStrategy: "implement:bounded-supervised-change" });
  task = transitionEngineeringTask(task, { to: "awaiting_approval", actor: "worker", message: "Exact proposal ready.", at });
  const taskHash = task.proposalHash;
  assert.throws(() => assertEngineeringWorkspaceApply(task, { requestedBy: owner, taskHash }), /executing state/);

  task = recordEngineeringApproval(task, { approvedBy: owner, taskHash, expiresAt: Date.now() + 60_000, at });
  task = consumeEngineeringApproval(task, { approvedBy: owner, taskHash });
  task = transitionEngineeringTask(task, { to: "executing", actor: owner, message: "Owner approved exact proposal.", at });

  assert.equal(assertEngineeringWorkspaceApply(task, { requestedBy: owner, taskHash }), true);
  assert.throws(() => assertEngineeringWorkspaceApply(task, { requestedBy: "other-owner", taskHash }), /requesting owner/);
  assert.throws(() => assertEngineeringWorkspaceApply(task, { requestedBy: owner, taskHash: "b".repeat(64) }), /exact owner-approved/);
  assert.throws(() => assertEngineeringWorkspaceApply(task, { requestedBy: owner, taskHash, now: Date.now() + 10 * 60_000 }), /consumed, unexpired/);

  const unconsumed = { ...task, approvals: task.approvals.map(item => ({ ...item, consumed: false })) };
  assert.throws(() => assertEngineeringWorkspaceApply(unconsumed, { requestedBy: owner, taskHash }), /consumed, unexpired/);
});
