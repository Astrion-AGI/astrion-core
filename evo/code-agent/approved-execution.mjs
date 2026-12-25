import { createHash } from "node:crypto";
import { validateCodeTask, validateCodeBranch } from "./write-policy.mjs";

function gitBlobSha(content) {
  const size = Buffer.byteLength(content, "utf8");
  return createHash("sha1").update("blob " + size + "\0").update(content, "utf8").digest("hex");
}

function assertSha(value, label) {
  if (typeof value !== "string" || !/^[a-f0-9]{40}$/i.test(value)) {
    throw new Error(label + " must be a 40-character Git SHA.");
  }
  return value.toLowerCase();
}

function assertAdapter(adapter) {
  const required = ["resolveRef", "readFile", "createTree", "createCommit", "createBranch"];
  for (const method of required) {
    if (typeof adapter?.[method] !== "function") throw new Error("Execution adapter is missing " + method + "().");
  }
}

export async function applyApprovedEngineeringProposal({
  task,
  approvedBy,
  baseCommitSha,
  baseTreeSha,
  adapter,
  now = Date.now(),
  assertExecutionClaim = async () => true
} = {}) {
  assertAdapter(adapter);
  if (typeof assertExecutionClaim !== "function") throw new Error("An execution-claim verifier must be a function.");
  if (!task || task.schemaVersion !== 1 || task.state !== "executing") {
    throw new Error("Only a task with a durable execution claim can enter the code executor.");
  }
  if (approvedBy !== task.requestedBy) throw new Error("Only the requesting owner can execute this task.");
  const claim = task.result?.executionClaim;
  if (!claim || typeof claim.id !== "string" || !claim.id ||
      !Number.isFinite(claim.leaseExpiresAt) || claim.leaseExpiresAt <= now) {
    throw new Error("A current durable execution claim is required before repository writes.");
  }
  if (!task.approvals.some(item =>
    item.scope === "exact-code-task" &&
    item.approvedBy === approvedBy &&
    item.taskHash === task.proposalHash &&
    item.consumed === true &&
    Number.isFinite(item.expiresAt) &&
    Number.isFinite(Date.parse(item.consumedAt)) &&
    Date.parse(item.consumedAt) <= item.expiresAt
  )) throw new Error("The exact owner approval must already be consumed before execution.");
  if (!task.proposal || !/^[a-f0-9]{64}$/.test(task.proposalHash || "")) {
    throw new Error("An exact hashed code proposal is required.");
  }
  const proposal = validateCodeTask(task.proposal);
  const actualProposalHash = createHash("sha256").update(JSON.stringify(proposal)).digest("hex");
  if (actualProposalHash !== task.proposalHash) throw new Error("The approved proposal hash does not match the current proposal.");
  const branchSlug = task.taskId.length <= 48
    ? task.taskId
    : task.taskId.slice(0, 39) + "-" + createHash("sha256").update(task.taskId).digest("hex").slice(0, 8);
  const branchName = validateCodeBranch("evo/task-" + branchSlug);
  const expectedBaseSha = assertSha(baseCommitSha, "Base commit SHA");
  const expectedTreeSha = assertSha(baseTreeSha, "Base tree SHA");

  const resolvedBase = await adapter.resolveRef(task.repository, task.baseRef);
  if (!resolvedBase || assertSha(resolvedBase.sha, "Resolved base commit SHA") !== expectedBaseSha ||
      assertSha(resolvedBase.treeSha, "Resolved base tree SHA") !== expectedTreeSha) {
    throw new Error("The repository base ref changed; re-inspect and regenerate the proposal before execution.");
  }

  const preflight = [];
  for (const file of proposal.files) {
    // Pin every preflight read to the exact commit whose tree will parent the atomic commit.
    // Reading by the moving branch name here creates a TOCTOU gap if the ref advances.
    const current = await adapter.readFile(task.repository, expectedBaseSha, file.path);
    if (file.operation === "create") {
      if (current !== null) throw new Error("Create target already exists; execution stopped before any write: " + file.path);
    } else {
      if (!current || assertSha(current.sha, "Current file blob SHA") !== file.expectedSha.toLowerCase()) {
        throw new Error("Update target changed since inspection; execution stopped before any write: " + file.path);
      }
      if (gitBlobSha(current.content) !== current.sha.toLowerCase()) {
        throw new Error("Repository returned content that does not match its Git blob SHA: " + file.path);
      }
    }
    preflight.push(file);
  }

  await assertExecutionClaim();
  const treeElements = preflight.map(file => ({
    path: file.path,
    mode: "100644",
    type: "blob",
    content: file.content
  }));
  const tree = await adapter.createTree(task.repository, treeElements, expectedTreeSha);
  const treeSha = assertSha(tree?.sha, "Created tree SHA");
  await assertExecutionClaim();
  const commit = await adapter.createCommit(
    task.repository,
    "evo: " + proposal.objective.slice(0, 60),
    treeSha,
    expectedBaseSha
  );
  const commitSha = assertSha(commit?.sha, "Created commit SHA");

  // Branch creation is the sole repository ref mutation. It occurs only after
  // all files have passed preflight and one atomic tree/commit has been built.
  // A timeout or a lost storage write can leave the branch created even when
  // the worker never receives confirmation. Reconcile that outcome by checking
  // the deterministic task branch's complete Git tree before treating it as done.
  let branchCommitSha = commitSha;
  await assertExecutionClaim();
  try {
    const created = await adapter.createBranch(task.repository, branchName, commitSha);
    if (created?.sha !== undefined && assertSha(created.sha, "Created branch commit SHA") !== commitSha) {
      throw new Error("GitHub confirmed a task branch at an unexpected commit.");
    }
  } catch (createError) {
    const existing = await adapter.resolveRef(task.repository, branchName).catch(() => null);
    const existingParents = Array.isArray(existing?.parentShas)
      ? existing.parentShas.map(parent => assertSha(parent, "Existing task branch parent SHA"))
      : [];
    if (!existing ||
        assertSha(existing.treeSha, "Existing task branch tree SHA") !== treeSha ||
        existingParents.length !== 1 ||
        existingParents[0] !== expectedBaseSha) {
      throw createError;
    }
    branchCommitSha = assertSha(existing.sha, "Existing task branch commit SHA");
  }

  const changedFiles = preflight.map(file => ({ path: file.path, operation: file.operation }));
  const checkpointEvidence = {
    branch: branchName,
    commitSha: branchCommitSha,
    treeSha,
    baseCommitSha: expectedBaseSha,
    changedFiles,
    approvalConsumed: true
  };
  // Keep the checkpoint in the original awaiting_approval -> executing
  // revision. This lets the worker persist one recoverable executing snapshot
  // without introducing an uncheckpointed intermediate revision.
  const checkpointTask = JSON.parse(JSON.stringify(task));
  checkpointTask.result = {
    ...(checkpointTask.result && typeof checkpointTask.result === "object" ? checkpointTask.result : {}),
    ...checkpointEvidence
  };
  const lastEvent = checkpointTask.events[checkpointTask.events.length - 1];
  lastEvent.message = "Atomic task branch is confirmed; durable execution checkpoint recorded.";
  lastEvent.evidence = checkpointEvidence;

  return Object.freeze({
    task: checkpointTask,
    repository: task.repository,
    baseRef: task.baseRef,
    baseCommitSha: expectedBaseSha,
    branch: branchName,
    commitSha: branchCommitSha,
    treeSha,
    changedFiles,
    approvalConsumed: true,
    writesPerformed: true,
    testsExecuted: false,
    pullRequestCreated: false,
    merged: false,
    deployed: false
  });
}

export const APPROVED_EXECUTION_POLICY = Object.freeze({
  approvalScope: "exact-code-task",
  approvalOneTime: true,
  approvalTtlMaxMinutes: 15,
  maxFiles: 20,
  maxFileBytes: 200_000,
  maxTaskBytes: 1_000_000,
  writeMethod: "single-git-tree-commit",
  branchPattern: "evo/task-<task-id>",
  mayDelete: false,
  mayRunCommands: false,
  mayCreatePullRequest: false,
  mayMerge: false,
  mayDeploy: false
});
