import {
  createEngineeringTask,
  transitionEngineeringTask,
  attachEngineeringPlan,
  attachEngineeringProposal,
  recordEngineeringApproval
} from "./engineering-orchestrator.mjs";
import { createGitHubAtomicAdapter } from "./github-atomic-adapter.mjs";
import { createGitHubCiEvidenceReader } from "./github-ci-evidence-reader.mjs";
import {
  beginApprovedEngineeringExecution,
  finalizeEngineeringTaskFromGitHub
} from "./engineering-pipeline.mjs";

function assertOwner(stored, ownerId) {
  if (!stored || stored.requested_by !== ownerId) {
    throw new Error("Engineering task was not found for this owner.");
  }
  return stored;
}

function executionCheckpoint(task) {
  const checkpoint = task?.result;
  if (!checkpoint || typeof checkpoint.branch !== "string" ||
      !/^[a-f0-9]{40}$/.test(checkpoint.commitSha || "") ||
      !/^[a-f0-9]{40}$/.test(checkpoint.treeSha || "") ||
      !/^[a-f0-9]{40}$/.test(checkpoint.baseCommitSha || "")) {
    throw new Error("Execution checkpoint is incomplete; refusing to repeat repository writes.");
  }
  return checkpoint;
}

export function createEngineeringTaskCommandHandler({
  store,
  getGitHubToken = () => process.env.ASTRION_GITHUB_TOKEN || process.env.GITHUB_TOKEN,
  adapterFactory = createGitHubAtomicAdapter,
  ciReaderFactory = createGitHubCiEvidenceReader,
  enqueueFinalization = async () => null,
  allowedRepository = "Astrion-AGI/astrion-core",
  now = Date.now
} = {}) {
  if (!store || typeof store.get !== "function" || typeof store.save !== "function" ||
      typeof store.create !== "function") {
    throw new Error("A durable engineering task store is required.");
  }
  if (typeof getGitHubToken !== "function" || typeof adapterFactory !== "function" ||
      typeof ciReaderFactory !== "function" || typeof enqueueFinalization !== "function" ||
      typeof now !== "function" || typeof allowedRepository !== "string" || !allowedRepository.trim()) {
    throw new Error("Engineering task handler dependencies are invalid.");
  }

  async function getOwnedTask(taskId, ownerId) {
    if (!ownerId) throw new Error("An authenticated owner is required for engineering work.");
    return assertOwner(await store.get(taskId), ownerId);
  }

  async function finalizeStoredTask(stored) {
    if (stored.snapshot.state === "ready_for_review") {
      return {
        task: stored.snapshot,
        revision: stored.revision,
        alreadyFinalized: true,
        readyForOwnerReview: true,
        pullRequestCreated: false,
        merged: false,
        deployed: false
      };
    }
    if (stored.snapshot.state !== "testing") {
      throw new Error("Only a task awaiting commit-bound CI can be finalized.");
    }
    const token = getGitHubToken();
    if (!token) throw new Error("A GitHub token is required to verify commit-bound quality evidence.");
    const finalized = await finalizeEngineeringTaskFromGitHub({
      task: stored.snapshot,
      ciReader: ciReaderFactory({ token })
    });
    const saved = await store.save(finalized.task, stored.revision);
    return {
      task: saved?.snapshot || finalized.task,
      revision: saved?.revision ?? finalized.task.revision,
      ci: finalized.ci,
      readyForOwnerReview: true,
      pullRequestCreated: false,
      merged: false,
      deployed: false
    };
  }

  async function approveTask(payload, ownerId) {
    const stored = await getOwnedTask(payload.taskId, ownerId);
    if (payload.phase === "finalize") {
      if (payload.taskHash !== stored.snapshot.proposalHash) {
        throw new Error("CI finalization phase must match the task's exact approved proposal hash.");
      }
      return finalizeStoredTask(stored);
    }

    if (stored.snapshot.state === "executing") {
      const checkpoint = executionCheckpoint(stored.snapshot);
      const recovered = transitionEngineeringTask(stored.snapshot, {
        to: "testing",
        actor: "evo-ci-controller",
        message: "Recovered the durable execution checkpoint after an interrupted task-state update.",
        evidence: checkpoint
      });
      const saved = await store.save(recovered, stored.revision);
      const finalizationCommandId = await enqueueFinalization(payload.taskId);
      return {
        task: saved?.snapshot || recovered,
        revision: saved?.revision ?? recovered.revision,
        finalizationCommandId,
        recoveredExecution: true,
        execution: {
          branch: checkpoint.branch,
          commitSha: checkpoint.commitSha,
          changedFiles: checkpoint.changedFiles,
          approvalConsumed: checkpoint.approvalConsumed,
          testsExecuted: false,
          pullRequestCreated: false,
          merged: false,
          deployed: false
        },
        message: "Recovered the already-created task branch from its durable checkpoint; no repository writes were repeated."
      };
    }

    if (stored.snapshot.state === "ready_for_review") {
      return finalizeStoredTask(stored);
    }
    if (stored.snapshot.state === "testing") {
      const finalizationCommandId = await enqueueFinalization(payload.taskId);
      return {
        task: stored.snapshot,
        revision: stored.revision,
        finalizationCommandId,
        alreadyExecuting: true,
        message: "This approved task already has a durable execution commit; CI finalization is queued or already queued."
      };
    }
    if (stored.snapshot.state !== "awaiting_approval") {
      throw new Error("The engineering task is not awaiting approval or recoverable execution.");
    }

    const token = getGitHubToken();
    if (!token) throw new Error("A GitHub token with repository contents-write permission is required for approved code execution.");
    const adapter = adapterFactory({ token });
    const base = await adapter.resolveRef(stored.snapshot.repository, stored.snapshot.baseRef);
    const approvedTask = recordEngineeringApproval(stored.snapshot, {
      approvedBy: ownerId,
      taskHash: payload.taskHash,
      expiresAt: now() + 5 * 60_000
    });
    const approvalSaved = await store.save(approvedTask, stored.revision);
    const started = await beginApprovedEngineeringExecution({
      task: approvalSaved?.snapshot || approvedTask,
      approvedBy: ownerId,
      baseCommitSha: base.sha,
      baseTreeSha: base.treeSha,
      adapter,
      now: now()
    });
    const executingSaved = await store.save(
      started.execution.task,
      approvalSaved?.revision ?? approvedTask.revision
    );
    const saved = await store.save(
      started.task,
      executingSaved?.revision ?? started.execution.task.revision
    );
    const finalizationCommandId = await enqueueFinalization(payload.taskId);
    return {
      task: saved?.snapshot || started.task,
      revision: saved?.revision ?? started.task.revision,
      finalizationCommandId,
      execution: {
        branch: started.execution.branch,
        commitSha: started.execution.commitSha,
        changedFiles: started.execution.changedFiles,
        approvalConsumed: started.execution.approvalConsumed,
        testsExecuted: false,
        pullRequestCreated: false,
        merged: false,
        deployed: false
      },
      message: "Approved proposal committed to an isolated task branch. Commit-bound CI finalization was automatically queued with bounded retries."
    };
  }

  return async function handleEngineeringTaskCommand(workspace, payload, ownerId) {
    if (workspace === "engineering-task-create") {
      if (!ownerId) throw new Error("An authenticated owner is required to create an engineering task.");
      if (payload.repository !== allowedRepository) throw new Error("Engineering tasks are restricted to the configured ASTRION repository.");
      const task = createEngineeringTask({ ...payload, requestedBy: ownerId });
      const stored = await store.create(task);
      return { task: stored?.snapshot || task, revision: stored?.revision ?? task.revision };
    }
    if (workspace === "engineering-task-transition") {
      const stored = await getOwnedTask(payload.taskId, ownerId);
      const next = transitionEngineeringTask(stored.snapshot, {
        to: payload.to,
        actor: "evo-worker",
        message: payload.message,
        evidence: payload.evidence ?? null
      });
      const saved = await store.save(next, stored.revision);
      return { task: saved?.snapshot || next, revision: saved?.revision ?? next.revision };
    }
    if (workspace === "engineering-task-attach") {
      const stored = await getOwnedTask(payload.taskId, ownerId);
      let next = attachEngineeringPlan(stored.snapshot, payload.plan, { actor: "evo-worker" });
      let saved = await store.save(next, stored.revision);
      next = attachEngineeringProposal(saved?.snapshot || next, payload.proposal, {
        actor: "evo-worker",
        repairAttempt: payload.repairAttempt ?? 0
      });
      saved = await store.save(next, saved?.revision ?? next.revision - 1);
      next = transitionEngineeringTask(saved?.snapshot || next, {
        to: "awaiting_approval",
        actor: "evo-worker",
        message: "Validated plan and exact code proposal are ready for owner approval."
      });
      saved = await store.save(next, saved?.revision ?? next.revision - 1);
      return { task: saved?.snapshot || next, revision: saved?.revision ?? next.revision };
    }
    if (workspace === "engineering-task-approve") return approveTask(payload, ownerId);
    if (workspace === "engineering-task-get") {
      const stored = await getOwnedTask(payload.taskId, ownerId);
      return { task: stored.snapshot, revision: stored.revision };
    }
    return null;
  };
}
