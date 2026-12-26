import { randomUUID } from "node:crypto";
import {
  createEngineeringTask,
  transitionEngineeringTask,
  attachEngineeringPlan,
  attachEngineeringProposal,
  recordEngineeringApproval,
  consumeEngineeringApproval
} from "./engineering-orchestrator.mjs";
import { createGitHubAtomicAdapter } from "./github-atomic-adapter.mjs";
import { createGitHubCiEvidenceReader } from "./github-ci-evidence-reader.mjs";
import { createEngineeringPlan } from "./engineering-planner.mjs";
import { createEngineeringCodeProposal } from "./engineering-code-proposal.mjs";
import { createEngineeringRepositoryInspector } from "./engineering-repository-inspector.mjs";
import { getProviderConfiguration } from "../browser-agent/model-providers.mjs";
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
  env = process.env,
  inspectorFactory = createEngineeringRepositoryInspector,
  planFactory = createEngineeringPlan,
  proposalFactory = createEngineeringCodeProposal,
  now = Date.now,
  claimIdFactory = randomUUID
} = {}) {
  if (!store || typeof store.get !== "function" || typeof store.save !== "function" ||
      typeof store.create !== "function") {
    throw new Error("A durable engineering task store is required.");
  }
  if (typeof getGitHubToken !== "function" || typeof adapterFactory !== "function" ||
      typeof ciReaderFactory !== "function" || typeof enqueueFinalization !== "function" ||
      typeof now !== "function" || typeof claimIdFactory !== "function" || typeof allowedRepository !== "string" || !allowedRepository.trim() ||
      !env || typeof env !== "object" || typeof inspectorFactory !== "function" ||
      typeof planFactory !== "function" || typeof proposalFactory !== "function") {
    throw new Error("Engineering task handler dependencies are invalid.");
  }

  async function getOwnedTask(taskId, ownerId) {
    if (!ownerId) throw new Error("An authenticated owner is required for engineering work.");
    return assertOwner(await store.get(taskId), ownerId);
  }

  function assertAutoPrepareConfig() {
    if (env.ASTRION_EVO_AUTOPREPARE_ENABLED !== "true" ||
        env.ASTRION_EVO_FREE_PROVIDER_CONFIRMED !== "true") {
      throw new Error("Autonomous planning is disabled. It requires both ASTRION_EVO_AUTOPREPARE_ENABLED=true and ASTRION_EVO_FREE_PROVIDER_CONFIRMED=true.");
    }
    const provider = String(env.ASTRION_EVO_PROVIDER || "groq").toLowerCase();
    if (provider !== "groq") {
      throw new Error("Autonomous preparation currently supports only the configured Groq provider; other providers are not wired into this runtime.");
    }
    const providerConfig = getProviderConfiguration({ env });
    if (!providerConfig.configured) {
      throw new Error("Autonomous preparation requires the configured " + providerConfig.credentialVariable + " credential before task creation.");
    }
    const token = getGitHubToken();
    if (!token) throw new Error("A GitHub token with repository Contents read permission is required for autonomous inspection.");
    return { provider, token };
  }

  async function autoPrepareTask(stored, taskId) {
    const { provider, token } = assertAutoPrepareConfig();
    let task = stored.snapshot;
    let revision = stored.revision;
    if (task.state === "queued") {
      task = transitionEngineeringTask(task, {
        to: "inspecting", actor: "evo-worker", message: "Started bounded read-only repository inspection."
      });
      const saved = await store.save(task, revision);
      task = saved?.snapshot || task;
      revision = saved?.revision ?? task.revision;
    }
    if (task.state === "inspecting") {
      task = transitionEngineeringTask(task, {
        to: "planning", actor: "evo-worker", message: "Repository inspection is ready for bounded planning."
      });
      const saved = await store.save(task, revision);
      task = saved?.snapshot || task;
      revision = saved?.revision ?? task.revision;
    }
    if (task.state === "awaiting_approval") {
      return { task, revision, alreadyPrepared: true, requiresOwnerApproval: true, writesPerformed: false };
    }
    if (task.state !== "planning") {
      throw new Error("Autonomous preparation requires a queued, inspecting, or planning task.");
    }

    let inspection = null;
    const inspectRepository = async () => {
      if (!inspection) {
        const inspect = inspectorFactory({ token });
        inspection = await inspect({
          repository: task.repository,
          baseRef: task.baseRef,
          objective: task.objective,
          token
        });
      }
      return inspection;
    };

    // Persisted plan/proposal checkpoints are reused after queue retries. This
    // avoids paying for duplicate free-tier model calls or changing a proposal
    // merely because a worker lease expired between storage writes.
    if (!Array.isArray(task.plan) || task.plan.length === 0) {
      const snapshot = await inspectRepository();
      const plan = await planFactory({
        objective: task.objective,
        repository: task.repository,
        baseRef: task.baseRef,
        repositoryContext: snapshot.repositoryContext,
        provider,
        env
      });
      const next = attachEngineeringPlan(task, plan.steps, { actor: "evo-worker" });
      const saved = await store.save(next, revision);
      task = saved?.snapshot || next;
      revision = saved?.revision ?? task.revision;
    }

    if (!task.proposal || !/^[a-f0-9]{64}$/.test(task.proposalHash || "")) {
      const snapshot = await inspectRepository();
      const proposal = await proposalFactory({
        objective: task.objective,
        plan: task.plan,
        repository: task.repository,
        baseRef: task.baseRef,
        repositoryFiles: snapshot.files,
        provider,
        env
      });
      const next = attachEngineeringProposal(task, proposal, { actor: "evo-worker" });
      const saved = await store.save(next, revision);
      task = saved?.snapshot || next;
      revision = saved?.revision ?? task.revision;
    }

    const next = transitionEngineeringTask(task, {
      to: "awaiting_approval",
      actor: "evo-worker",
      message: "Autonomous read-only inspection, planning, and code proposal are complete; owner approval is required before any write."
    });
    const saved = await store.save(next, revision);
    task = saved?.snapshot || next;
    revision = saved?.revision ?? task.revision;

    return {
      task,
      revision,
      inspection: inspection ? {
        commitSha: inspection.commitSha,
        treeSha: inspection.treeSha,
        inspectedFileCount: inspection.inspectedFileCount,
        inspectedBytes: inspection.inspectedBytes
      } : null,
      planStepCount: task.plan.length,
      proposalHash: task.proposalHash,
      requiresOwnerApproval: true,
      writesPerformed: false,
      externalOperationsAllowed: false
    };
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
      if (stored.snapshot.result?.commitSha) {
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
      const claim = stored.snapshot.result?.executionClaim;
      if (!claim || !Number.isFinite(claim.leaseExpiresAt) || claim.leaseExpiresAt > now()) {
        throw new Error("This task already has an active execution claim; duplicate workers are refused.");
      }
      const renewed = transitionEngineeringTask(stored.snapshot, {
        to: "executing",
        actor: "evo-worker",
        message: "Recovered an expired execution claim; deterministic branch reconciliation protects retry."
      });
      renewed.result = {
        ...(renewed.result || {}),
        executionClaim: { id: claimIdFactory(), leaseExpiresAt: now() + 15 * 60_000 }
      };
      const claimSaved = await store.save(renewed, stored.revision);
      const claimed = claimSaved?.snapshot || renewed;
      const claimedRevision = claimSaved?.revision ?? renewed.revision;
      const token = getGitHubToken();
      if (!token) throw new Error("A GitHub token with repository contents-write permission is required for approved code execution.");
      const adapter = adapterFactory({ token });
      const started = await beginApprovedEngineeringExecution({
        task: claimed,
        approvedBy: ownerId,
        baseCommitSha: claimed.result.executionBaseCommitSha,
        baseTreeSha: claimed.result.executionBaseTreeSha,
        adapter,
        now: now(),
        assertExecutionClaim: async () => {
          const current = await store.get(payload.taskId);
          const activeClaim = current?.snapshot?.result?.executionClaim;
          if (current?.snapshot?.state !== "executing" ||
              activeClaim?.id !== claimed.result.executionClaim.id ||
              !Number.isFinite(activeClaim.leaseExpiresAt) || activeClaim.leaseExpiresAt <= now()) {
            throw new Error("Execution claim was lost or expired before a repository write; refusing stale worker activity.");
          }
        }
      });
      const saved = await store.save(started.task, claimedRevision);
      const finalizationCommandId = await enqueueFinalization(payload.taskId);
      return {
        task: saved?.snapshot || started.task,
        revision: saved?.revision ?? started.task.revision,
        finalizationCommandId,
        recoveredExecution: true,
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
        message: "Recovered an expired execution claim and reconciled the deterministic task branch."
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
      expiresAt: now() + 5 * 60_000,
      advanceRevision: false
    });
    const consumedTask = consumeEngineeringApproval(approvedTask, {
      approvedBy: ownerId,
      taskHash: payload.taskHash,
      now: now()
    });
    const claimedTask = transitionEngineeringTask(consumedTask, {
      to: "executing",
      actor: ownerId,
      message: "Owner approval consumed and execution atomically claimed before any repository write."
    });
    claimedTask.result = {
      ...(claimedTask.result || {}),
      executionBaseCommitSha: base.sha,
      executionBaseTreeSha: base.treeSha,
      executionClaim: { id: claimIdFactory(), leaseExpiresAt: now() + 15 * 60_000 }
    };
    const claimSaved = await store.save(claimedTask, stored.revision);
    const claimed = claimSaved?.snapshot || claimedTask;
    const claimedRevision = claimSaved?.revision ?? claimedTask.revision;
    const started = await beginApprovedEngineeringExecution({
      task: claimed,
      approvedBy: ownerId,
      baseCommitSha: base.sha,
      baseTreeSha: base.treeSha,
      adapter,
      now: now(),
      assertExecutionClaim: async () => {
          const current = await store.get(payload.taskId);
          const activeClaim = current?.snapshot?.result?.executionClaim;
          if (current?.snapshot?.state !== "executing" ||
              activeClaim?.id !== claimed.result.executionClaim.id ||
              !Number.isFinite(activeClaim.leaseExpiresAt) || activeClaim.leaseExpiresAt <= now()) {
            throw new Error("Execution claim was lost or expired before a repository write; refusing stale worker activity.");
          }
        }
    });
    const saved = await store.save(started.task, claimedRevision);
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
      message: "The one-time approval and execution claim were persisted atomically before repository writes. Commit-bound CI finalization was queued."
    };
  }

  return async function handleEngineeringTaskCommand(workspace, payload, ownerId) {
    if (workspace === "engineering-task-create") {
      if (!ownerId) throw new Error("An authenticated owner is required to create an engineering task.");
      if (payload.repository !== allowedRepository) throw new Error("Engineering tasks are restricted to the configured ASTRION repository.");
      if (payload.autoGenerate === true) assertAutoPrepareConfig();
      const task = createEngineeringTask({ ...payload, requestedBy: ownerId });
      const stored = await store.create(task);
      if (payload.autoGenerate === true) {
        return autoPrepareTask(stored || { snapshot: task, revision: task.revision }, payload.taskId);
      }
      return { task: stored?.snapshot || task, revision: stored?.revision ?? task.revision };
    }
    if (workspace === "engineering-task-transition") {
      const stored = await getOwnedTask(payload.taskId, ownerId);
      // Public queue transitions are deliberately limited to safe stop/recovery
      // states. Execution, testing and owner-review readiness have dedicated
      // handlers that verify approval, durable checkpoints and GitHub CI.
      if (!["blocked", "failed", "cancelled"].includes(payload.to)) {
        throw new Error("This task transition requires its dedicated verified workflow; generic transitions cannot execute, test, or finalize work.");
      }
      const next = transitionEngineeringTask(stored.snapshot, {
        to: payload.to,
        actor: "evo-worker",
        message: payload.message
      });
      const saved = await store.save(next, stored.revision);
      return { task: saved?.snapshot || next, revision: saved?.revision ?? next.revision };
    }
    if (workspace === "engineering-task-attach") {
      const stored = await getOwnedTask(payload.taskId, ownerId);
      if (payload.autoGenerate === true) return autoPrepareTask(stored, payload.taskId);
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
    if (workspace === "engineering-task-list") {
      if (!ownerId) throw new Error("An authenticated owner is required to list engineering tasks.");
      if (typeof store.listForOwner !== "function") throw new Error("Owner-scoped engineering task history is not configured in this runtime.");
      const tasks = await store.listForOwner(ownerId, payload.limit ?? 25);
      if (!Array.isArray(tasks)) throw new Error("The owner-scoped engineering task history response is invalid.");
      return { tasks, count: tasks.length, limit: payload.limit ?? 25 };
    }
    return null;
  };
}
