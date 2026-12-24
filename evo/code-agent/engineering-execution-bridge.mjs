import { timingSafeEqual } from "node:crypto";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const SHA = /^[a-f0-9]{40}$/;
const HASH = /^[a-f0-9]{64}$/;
const NONCE = /^[a-f0-9]{32}$/;
const TASK_ID = /^[a-z0-9][a-z0-9-]{7,63}$/;

function equalHash(left, right) {
  if (typeof left !== "string" || typeof right !== "string" || !HASH.test(left) || !HASH.test(right)) return false;
  return timingSafeEqual(Buffer.from(left, "hex"), Buffer.from(right, "hex"));
}

export function createApprovedExecutionGrant(task, {
  approvedBy, baseSha = task?.executionBaseSha, branch = task?.executionBranch,
  nonce, now = Date.now()
} = {}) {
  if (!task || task.schemaVersion !== 1 || task.state !== "executing") {
    throw new Error("An owner-approved engineering task in executing state is required.");
  }
  if (!TASK_ID.test(task.taskId || "") || task.taskId.length > 48 || !UUID.test(approvedBy || "") || approvedBy !== task.requestedBy) {
    throw new Error("Execution grant must be bound to the requesting owner and exact task.");
  }
  if (!equalHash(task.proposalHash, task.approvals?.findLast(item =>
    item.scope === "exact-code-task" && item.approvedBy === approvedBy &&
    item.taskHash === task.proposalHash && item.consumed === true
  )?.taskHash)) {
    throw new Error("Execution grant must match the consumed approval for the exact proposal.");
  }
  if (!SHA.test(baseSha || "") || baseSha !== task.executionBaseSha) {
    throw new Error("Execution grant requires the exact repository base SHA captured before approval.");
  }
  if (typeof branch !== "string" || branch !== task.executionBranch ||
      branch !== "evo/task-" + task.taskId || branch.length > 120) {
    throw new Error("Execution grant branch is not the deterministic task branch.");
  }
  if (!NONCE.test(nonce || "")) throw new Error("Execution grant requires a fresh 128-bit nonce.");
  const approval = task.approvals.findLast(item =>
    item.scope === "exact-code-task" && item.approvedBy === approvedBy &&
    equalHash(item.taskHash, task.proposalHash) && item.consumed === true
  );
  if (!approval || !Number.isFinite(approval.expiresAt) || approval.expiresAt <= now || approval.expiresAt > now + 15 * 60_000) {
    throw new Error("Execution grant requires a consumed, unexpired owner approval.");
  }
  return Object.freeze({
    taskId: task.taskId,
    taskHash: task.proposalHash,
    approvedBy,
    baseSha,
    branch,
    expiresAt: approval.expiresAt,
    nonce
  });
}

export function buildApprovedWorkspaceApplyCommand(task, grant) {
  if (!task || !grant || grant.taskId !== task.taskId ||
      grant.taskHash !== task.proposalHash || grant.approvedBy !== task.requestedBy ||
      !task.proposal || typeof task.proposal !== "object" || Array.isArray(task.proposal)) {
    throw new Error("Approved workspace command does not match the persisted task and proposal.");
  }
  return Object.freeze({
    command: "workspace_apply",
    requestedBy: task.requestedBy,
    payload: Object.freeze({
      taskId: task.taskId,
      task: task.proposal,
      approval: Object.freeze({ ...grant })
    })
  });
}
