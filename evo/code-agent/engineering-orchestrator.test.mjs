import test from "node:test";
import assert from "node:assert/strict";
import {
  createEngineeringTask, validateEngineeringPlan, attachEngineeringPlan, attachEngineeringProposal,
  transitionEngineeringTask, recordEngineeringApproval, consumeEngineeringApproval,
  recordPullRequestApproval, consumePullRequestApproval, attachPublishedPullRequest,
  getEngineeringTaskCapabilities, ENGINEERING_ORCHESTRATOR_POLICY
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


test("requires a separate owner approval before publishing a tested proposal as a pull request", () => {
  let task = planningTask();
  task = attachEngineeringPlan(task, { plan });
  task = attachEngineeringProposal(task, { objective: task.objective, files: [{ path: "evo/code-agent/approved.mjs", operation: "create", content: "export const approved = true;\n" }] });
  task = transitionEngineeringTask(task, { to: "awaiting_approval", actor: "system", message: "Proposal ready." });
  task = recordEngineeringApproval(task, { approvedBy: owner, taskHash: task.proposalHash, expiresAt: Date.now() + 60_000 });
  task = consumeEngineeringApproval(task, { approvedBy: owner, taskHash: task.proposalHash });
  task = transitionEngineeringTask(task, { to: "executing", actor: owner, message: "Owner approved exact code." });
  task = transitionEngineeringTask(task, { to: "testing", actor: "worker", message: "Tests running." });
  task = transitionEngineeringTask(task, {
    to: "ready_for_review", actor: "worker", message: "Hosted tests passed.",
    evidence: { hostedExecution: { testsPassed: true, tests: [{ suite: "code-agent", passed: true }] } }
  });

  assert.equal(getEngineeringTaskCapabilities(task).canRequestPullRequestPublication, true);
  assert.equal(getEngineeringTaskCapabilities(task).mayCreatePullRequest, false);
  assert.throws(() => recordPullRequestApproval(task, {
    approvedBy: "other-owner", taskHash: task.proposalHash, expiresAt: Date.now() + 60_000
  }), /Only the requesting owner/);

  task = recordPullRequestApproval(task, {
    approvedBy: owner, taskHash: task.proposalHash, expiresAt: Date.now() + 60_000
  });
  assert.equal(getEngineeringTaskCapabilities(task).canPublishPullRequest, true);
  task = consumePullRequestApproval(task, { approvedBy: owner, taskHash: task.proposalHash });
  assert.equal(getEngineeringTaskCapabilities(task).canPublishPullRequest, false);

  task = attachPublishedPullRequest(task, {
    publication: {
      number: 153,
      url: "https://github.com/Astrion-AGI/astrion-core/pull/153",
      branch: "evo/task-operator-0001-12345678",
      commitSha: "b".repeat(40),
      baseRef: task.baseRef,
      baseSha: task.baseSha,
      proposalHash: task.proposalHash
    }
  });
  assert.equal(task.state, "ready_for_review");
  assert.equal(task.result.pullRequest.number, 153);
  assert.equal(getEngineeringTaskCapabilities(task).canRequestPullRequestPublication, false);
});

test("rejects pull-request publication when hosted tests failed or the base approval changed", () => {
  let task = planningTask();
  task = attachEngineeringPlan(task, { plan });
  task = attachEngineeringProposal(task, { objective: task.objective, files: [{ path: "evo/code-agent/approved.mjs", operation: "create", content: "export {};\n" }] });
  task = transitionEngineeringTask(task, { to: "awaiting_approval", actor: "system", message: "Proposal ready." });
  task = recordEngineeringApproval(task, { approvedBy: owner, taskHash: task.proposalHash, expiresAt: Date.now() + 60_000 });
  task = consumeEngineeringApproval(task, { approvedBy: owner, taskHash: task.proposalHash });
  task = transitionEngineeringTask(task, { to: "executing", actor: owner, message: "Approved." });
  task = transitionEngineeringTask(task, { to: "testing", actor: "worker", message: "Testing." });
  task = transitionEngineeringTask(task, {
    to: "ready_for_review", actor: "worker", message: "Tests failed.",
    evidence: { hostedExecution: { testsPassed: false, tests: [{ suite: "code-agent", passed: false }] } }
  });
  assert.equal(getEngineeringTaskCapabilities(task).canRequestPullRequestPublication, false);
  assert.throws(() => recordPullRequestApproval(task, {
    approvedBy: owner, taskHash: task.proposalHash, expiresAt: Date.now() + 60_000
  }), /passing hosted test evidence/);
});
