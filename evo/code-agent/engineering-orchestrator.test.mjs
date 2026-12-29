import test from "node:test";
import assert from "node:assert/strict";
import {
  createEngineeringTask, validateEngineeringPlan, attachEngineeringPlan, attachEngineeringProposal,
  transitionEngineeringTask, recordEngineeringApproval, consumeEngineeringApproval, attachEngineeringResearchRun,
  getEngineeringTaskCapabilities, summarizeEngineeringTaskResearch, ENGINEERING_ORCHESTRATOR_POLICY
} from "./engineering-orchestrator.mjs";
import { createEvolutionaryResearchRun, recordResearchEvidence, advanceEvolutionaryResearchStage } from "./evolutionary-research-engine.mjs";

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
  assert.equal(task.evolutionaryResearchRun.stage, "learn");
  assert.equal(task.evolutionaryResearchRun.missionId, taskId);
  assert.equal(task.evolutionaryResearchRun.ownerId, owner);
  assert.equal(task.evolutionaryResearchRun.evidence.length, 1);
  assert.equal(task.evolutionaryResearchRun.evidence[0].kind, "user_input");
  assert.equal(task.evolutionaryResearchRun.evidence[0].sourceRef, "owner-request:" + taskId);
});

test("attaches append-only EIRP progress to the same owner-bound engineering task", () => {
  let task = createEngineeringTask({
    taskId, objective: "Build supervised Codespace engineering orchestration.",
    requestedBy: owner, repository: "Astrion-AGI/astrion-core", baseRef: "main", createdAt: at
  });
  let research = task.evolutionaryResearchRun;
  research = recordResearchEvidence(research, {
    id: "owner-brief-001", kind: "user_input", sourceRef: "owner-request:" + taskId,
    summary: "The owner requested supervised engineering orchestration.",
    sha256: "a".repeat(64), observedAt: at
  }, { actor: owner, at });
  research = advanceEvolutionaryResearchStage(research, { to: "understand", actor: "worker", at });
  task = attachEngineeringResearchRun(task, research, { actor: "worker", at });
  assert.equal(task.evolutionaryResearchRun.stage, "understand");
  assert.equal(task.evolutionaryResearchRun.evidence.length, 2);
  assert.equal(task.revision, 1);
  assert.equal(task.events.at(-1).message.includes("EIRP research revision"), true);
});

test("rejects cross-mission, cross-owner and rewritten EIRP research histories", () => {
  const task = createEngineeringTask({
    taskId, objective: "Build an operator.", requestedBy: owner,
    repository: "Astrion-AGI/astrion-core", baseRef: "main", createdAt: at
  });
  const otherTask = createEngineeringTask({
    taskId: "task-other-0001", objective: "Other mission.", requestedBy: owner,
    repository: "Astrion-AGI/astrion-core", baseRef: "main", createdAt: at
  });
  assert.throws(() => attachEngineeringResearchRun(task, otherTask.evolutionaryResearchRun, { actor: "worker", at }), /exact engineering mission/);
  let fork = createEvolutionaryResearchRun({
    runId: task.evolutionaryResearchRun.runId, missionId: taskId,
    objective: "Rewritten mission objective.", ownerId: owner, createdAt: at
  });
  fork = recordResearchEvidence(fork, {
    id: "fork-evidence-001", kind: "user_input", sourceRef: "forked-request",
    summary: "A deliberately rewritten branch of the mission history.",
    sha256: "d".repeat(64), observedAt: at
  }, { actor: owner, at });
  fork = recordResearchEvidence(fork, {
    id: "fork-evidence-002", kind: "user_input", sourceRef: "forked-request-amended",
    summary: "A second event advances the rewritten history beyond the original run.",
    sha256: "e".repeat(64), observedAt: at
  }, { actor: owner, at });
  assert.throws(() => attachEngineeringResearchRun(task, fork, { actor: "worker", at }), /history cannot be rewritten/);
  const tampered = structuredClone(task.evolutionaryResearchRun);
  tampered.events[0].actor = "untrusted-editor";
  assert.throws(() => attachEngineeringResearchRun(task, tampered, { actor: "worker", at }), /fingerprint/);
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

test("exposes an integrity-checked EIRP dossier bound to the exact engineering task and owner", () => {
  const task = createEngineeringTask({
    taskId,
    objective: "Build supervised Codespace engineering orchestration.",
    requestedBy: owner,
    repository: "Astrion-AGI/astrion-core",
    baseRef: "main",
    createdAt: at
  });
  const summary = summarizeEngineeringTaskResearch(task);
  assert.equal(summary.missionId, taskId);
  assert.equal(summary.ownerId, owner);
  assert.equal(summary.stage, "learn");
  assert.equal(summary.nextAction, "advance_to_understand");
  assert.equal(summary.counts.evidence, 1);
  const tampered = structuredClone(task);
  tampered.evolutionaryResearchRun.ownerId = "another-owner";
  assert.throws(() => summarizeEngineeringTaskResearch(tampered), /bound to the exact engineering mission/);
});
