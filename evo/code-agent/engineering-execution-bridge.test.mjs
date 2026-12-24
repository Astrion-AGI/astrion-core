import test from "node:test";
import assert from "node:assert/strict";
import { createApprovedExecutionGrant, buildApprovedWorkspaceApplyCommand } from "./engineering-execution-bridge.mjs";

const owner = "31111111-1111-4111-8111-111111111111";
const task = {
  schemaVersion: 1,
  taskId: "task-bridge-0001",
  requestedBy: owner,
  state: "executing",
  proposalHash: "a".repeat(64),
  proposal: { objective: "Add one safe file", files: [{ path: "evo/example.mjs", operation: "create", content: "export const ok = true;" }] },
  executionBaseSha: "b".repeat(40),
  executionBranch: "evo/task-task-bridge-0001",
  approvals: [{
    scope: "exact-code-task",
    approvedBy: owner,
    taskHash: "a".repeat(64),
    expiresAt: 1_800_000_300_000,
    consumed: true
  }]
};
const now = 1_800_000_000_000;
const nonce = "c".repeat(32);

test("creates a task-bound grant only from consumed, unexpired owner approval", () => {
  const grant = createApprovedExecutionGrant(task, { approvedBy: owner, nonce, now });
  assert.deepEqual(grant, {
    taskId: task.taskId, taskHash: task.proposalHash, approvedBy: owner,
    baseSha: task.executionBaseSha, branch: task.executionBranch,
    expiresAt: 1_800_000_300_000, nonce
  });
});

test("rejects mismatched owner, stale proposal, base SHA, branch and nonce", () => {
  assert.throws(() => createApprovedExecutionGrant(task, { approvedBy: "32222222-2222-4222-8222-222222222222", nonce, now }), /requesting owner/);
  assert.throws(() => createApprovedExecutionGrant({ ...task, proposalHash: "d".repeat(64) }, { approvedBy: owner, nonce, now }), /consumed approval/);
  assert.throws(() => createApprovedExecutionGrant(task, { approvedBy: owner, baseSha: "d".repeat(40), nonce, now }), /base SHA/);
  assert.throws(() => createApprovedExecutionGrant(task, { approvedBy: owner, branch: "main", nonce, now }), /deterministic task branch/);
  assert.throws(() => createApprovedExecutionGrant(task, { approvedBy: owner, nonce: "bad", now }), /128-bit nonce/);
  const expired = { ...task, approvals: task.approvals.map(item => ({ ...item, expiresAt: now })) };
  assert.throws(() => createApprovedExecutionGrant(expired, { approvedBy: owner, nonce, now }), /unexpired owner approval/);
  assert.throws(() => createApprovedExecutionGrant({ ...task, state: "awaiting_approval" }, { approvedBy: owner, nonce, now }), /executing state/);
});

test("builds only a workspace_apply command bound to the task owner and proposal", () => {
  const grant = createApprovedExecutionGrant(task, { approvedBy: owner, nonce, now });
  const command = buildApprovedWorkspaceApplyCommand(task, grant);
  assert.equal(command.command, "workspace_apply");
  assert.equal(command.requestedBy, owner);
  assert.equal(command.payload.taskId, task.taskId);
  assert.equal(command.payload.approval.taskHash, task.proposalHash);
  assert.equal(command.payload.approval.baseSha, task.executionBaseSha);
  assert.equal(command.payload.approval.nonce, nonce);
  assert.throws(() => buildApprovedWorkspaceApplyCommand({ ...task, proposalHash: "d".repeat(64) }, grant), /does not match/);
});
