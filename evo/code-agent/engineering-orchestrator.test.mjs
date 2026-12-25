import test from "node:test";
import assert from "node:assert/strict";
import {
  createEngineeringTask, validateEngineeringPlan, attachEngineeringPlan, attachEngineeringProposal,
  transitionEngineeringTask, recordEngineeringApproval, consumeEngineeringApproval,
  getEngineeringTaskCapabilities, replayEngineeringTaskEvents, ENGINEERING_ORCHESTRATOR_POLICY, requeueBlockedEngineeringTask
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
  let task = createEngineeringTask({ taskId, objective: "Build supervised Codespace engineering orchestration.", requestedBy: owner, repository: "Astrion-AGI/astrion-core", baseRef: "feat/evo-workspace-agent-runtime", baseSha: "a".repeat(40), createdAt: at });
  task = transitionEngineeringTask(task, { to: "inspecting", actor: "worker", message: "Repository inspection started.", at });
  task = transitionEngineeringTask(task, { to: "planning", actor: "worker", message: "Inspection completed; planning implementation.", at });
  return task;
}


test("replays a valid task event chain including planning and approval metadata events", () => {
  let task = planningTask();
  task = attachEngineeringPlan(task, plan, { actor: "worker", at });
  task = attachEngineeringProposal(task, proposal, { actor: "worker", at });
  task = transitionEngineeringTask(task, { to: "awaiting_approval", actor: "worker", message: "Ready for owner approval.", at });
  task = recordEngineeringApproval(task, {
    approvedBy: owner, taskHash: task.proposalHash, expiresAt: Date.now() + 60_000, at
  });
  const original = JSON.stringify(task);
  const replay = replayEngineeringTaskEvents(task);
  assert.equal(replay.valid, true);
  assert.equal(replay.state, task.state);
  assert.equal(replay.lastRevision, task.revision);
  assert.equal(replay.eventsVerified, task.events.length);
  assert.equal(replay.truncated, false);
  assert.match(replay.eventDigest, /^[a-f0-9]{64}$/);
  assert.equal(JSON.stringify(task), original, "verification must not mutate the persisted snapshot");
});

test("detects event gaps, state-chain tampering and snapshot divergence", () => {
  const task = planningTask();
  const gap = structuredClone(task);
  gap.events[1].revision += 2;
  assert.deepEqual(replayEngineeringTaskEvents(gap), { valid: false, reason: "event_revision_gap" });

  const chain = structuredClone(task);
  chain.events[1].from = "planning";
  assert.deepEqual(replayEngineeringTaskEvents(chain), { valid: false, reason: "event_state_chain_mismatch" });

  const wrongState = { ...task, state: "failed" };
  assert.deepEqual(replayEngineeringTaskEvents(wrongState), { valid: false, reason: "snapshot_state_does_not_match_event_tail" });

  const wrongRevision = { ...task, revision: task.revision + 1 };
  assert.deepEqual(replayEngineeringTaskEvents(wrongRevision), { valid: false, reason: "snapshot_revision_does_not_match_event_tail" });
});

test("rejects illegal transitions, malformed event fields and oversized event windows", () => {
  const task = planningTask();
  const illegal = structuredClone(task);
  illegal.events[2].to = "executing";
  assert.deepEqual(replayEngineeringTaskEvents(illegal), { valid: false, reason: "illegal_event_transition" });

  const malformed = structuredClone(task);
  malformed.events[1].at = "not-a-time";
  assert.deepEqual(replayEngineeringTaskEvents(malformed), { valid: false, reason: "malformed_event" });

  const oversized = { ...task, events: Array.from({ length: 1001 }, () => task.events[0]) };
  assert.deepEqual(replayEngineeringTaskEvents(oversized), { valid: false, reason: "invalid_task_snapshot_or_event_window" });
});

test("verifies a bounded truncated event window without pretending the missing prefix was replayed", () => {
  const task = planningTask();
  const window = {
    ...task,
    revision: 9,
    events: [
      { revision: 8, from: "planning", to: "planning", actor: "worker", message: "Earlier bounded metadata event.", at: at },
      { revision: 9, from: "planning", to: "awaiting_approval", actor: "worker", message: "Ready for review.", at: at }
    ],
    state: "awaiting_approval"
  };
  const replay = replayEngineeringTaskEvents(window);
  assert.equal(replay.valid, true);
  assert.equal(replay.truncated, true);
  assert.equal(replay.firstRevision, 8);
  assert.equal(replay.lastRevision, 9);
});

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
  assert.throws(() => createEngineeringTask({ taskId, objective: "x", requestedBy: owner, repository: "a/b", baseRef: "main", baseSha: "bad" }), /Base commit SHA/);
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
  const changedBase = { ...task, baseSha: "b".repeat(40) };
  assert.equal(getEngineeringTaskCapabilities(changedBase).canExecuteCode, false);
  assert.throws(() => consumeEngineeringApproval(changedBase, { approvedBy: owner, taskHash: hash }), /No valid unconsumed approval/);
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

test("only the requesting owner can explicitly requeue a lifecycle-paused task", () => {
  const owner = "00000000-0000-4000-8000-000000000001";
  let task = createEngineeringTask({
    taskId: "task-owner-requeue-01",
    objective: "Resume a lifecycle task after owner review.",
    requestedBy: owner,
    repository: "Astrion-AGI/astrion-core",
    baseRef: "feat/astrion-racing-foundation",
    baseSha: "a".repeat(40)
  });
  task = transitionEngineeringTask(task, { to: "inspecting", actor: "evo-lifecycle", message: "Inspect.", at: "2026-12-25T12:00:01.000Z" });
  task = transitionEngineeringTask(task, { to: "planning", actor: "evo-lifecycle", message: "Plan.", at: "2026-12-25T12:00:02.000Z" });
  task = transitionEngineeringTask(task, {
    to: "blocked", actor: "evo-lifecycle", message: "Provider not confirmed.",
    at: "2026-12-25T12:00:03.000Z",
    evidence: { lifecyclePause: { reason: "free_provider_not_confirmed", requiresOwner: true, details: {} } }
  });
  assert.throws(() => requeueBlockedEngineeringTask(task, {
    ownerId: "00000000-0000-4000-8000-000000000002",
    reason: "I am not the task owner."
  }), /requesting owner/);
  assert.throws(() => requeueBlockedEngineeringTask(task, { ownerId: owner, reason: "no" }), /requeue reason/);
  const resumed = requeueBlockedEngineeringTask(task, {
    ownerId: owner, reason: "Confirmed the free provider quota and restored the adapter.",
    at: "2026-12-25T12:05:00.000Z"
  });
  assert.equal(resumed.state, "planning");
  assert.equal(resumed.events.at(-1).actor, owner);
  assert.equal(resumed.result.lifecyclePause.requiresOwner, false);
  assert.equal(resumed.result.lifecyclePause.resolvedBy, owner);
  assert.match(resumed.result.lifecyclePause.resolutionReason, /free provider quota/);
});


test("rejects invalid timestamps before creating or mutating durable task events", () => {
  assert.throws(() => createEngineeringTask({
    taskId, objective: "Build an operator.", requestedBy: owner,
    repository: "Astrion-AGI/astrion-core", baseRef: "main", createdAt: "not-a-date"
  }), /creation timestamp must be a valid date-time/);

  const task = planningTask();
  assert.throws(() => transitionEngineeringTask(task, {
    to: "blocked", actor: "worker", message: "Invalid timestamp test.", at: "yesterday-ish"
  }), /Event timestamp must be a valid date-time/);
  assert.throws(() => attachEngineeringPlan(task, plan, {
    actor: "worker", at: "invalid"
  }), /Event timestamp must be a valid date-time/);
});
