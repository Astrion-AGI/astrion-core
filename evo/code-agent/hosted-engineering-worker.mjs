import { randomBytes } from "node:crypto";
import { executeApprovedEngineeringTask } from "./hosted-engineering-executor.mjs";
import { transitionEngineeringTask } from "./engineering-orchestrator.mjs";
import { startEngineeringTaskHeartbeat } from "./engineering-lease.mjs";
import { assessEngineeringRecovery } from "./recovery-supervisor.mjs";

const REPOSITORY = "Astrion-AGI/astrion-core";
const EXECUTOR_ACTOR = "evo-hosted-worker";

function noop() {}

function validSha(value) {
  return typeof value === "string" && /^[a-f0-9]{40}$/i.test(value);
}

/**
 * Claims and processes at most one durable engineering task.
 * All runtime dependencies are injected so this loop can be tested without
 * Supabase, Codespaces, browser sessions, credentials or network access.
 */
export async function processOneLeasedEngineeringTask({
  store,
  workerId,
  workspace,
  runTests,
  resolveBaseSha,
  startHeartbeat = startEngineeringTaskHeartbeat,
  executeTask = executeApprovedEngineeringTask,
  advanceLifecycle = null,
  nonceFactory = () => randomBytes(16).toString("hex"),
  onResult = noop,
  onWarning = noop
} = {}) {
  if (!store || typeof store.claimNext !== "function" ||
      typeof store.get !== "function" ||
      typeof store.save !== "function" || typeof store.release !== "function" ||
      typeof workerId !== "string" || !/^[a-z0-9][a-z0-9._-]{2,63}$/.test(workerId) ||
      !workspace || typeof workspace.createWorkspaceTask !== "function" ||
      typeof workspace.removeWorkspaceTask !== "function" ||
      typeof runTests !== "function" || typeof resolveBaseSha !== "function" ||
      typeof executeTask !== "function") {
    throw new Error("The hosted engineering worker requires task storage, workspace, test and base-ref adapters.");
  }

  const claim = await store.claimNext(workerId);
  if (!claim) return { processed: false };

  const taskId = claim.task_id;
  const stored = { snapshot: claim.snapshot, revision: claim.revision };
  if (typeof taskId !== "string" || stored.snapshot?.taskId !== taskId ||
      claim.lease_owner !== workerId || stored.snapshot.revision !== stored.revision ||
      typeof claim.lease_token !== "string" ||
      !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(claim.lease_token)) {
    throw new Error("Hosted engineering task lease returned an inconsistent snapshot.");
  }

  const leasedStore = {
    save: (snapshot, expectedRevision) => store.save(snapshot, expectedRevision, { workerId, leaseToken: claim.lease_token })
  };
  const warn = (...args) => {
    try { onWarning(...args); } catch { /* Observability must never compromise lease cleanup. */ }
  };
  const leaseController = new AbortController();
  const leaseLost = reason => {
    if (!leaseController.signal.aborted) {
      leaseController.abort(reason instanceof Error ? reason : new Error("Hosted engineering task lease was lost."));
      warn("task_lease_lost", taskId, String(reason?.message || reason || "lease heartbeat failed").slice(0, 200));
    }
  };
  let stopHeartbeat = noop;
  let result;
  let leaseReleased = false;
  let processingError = null;
  try {
    if (stored.snapshot.repository !== REPOSITORY || !validSha(stored.snapshot.baseSha)) {
      const blocked = transitionEngineeringTask(stored.snapshot, {
        to: "blocked",
        actor: EXECUTOR_ACTOR,
        message: "Hosted execution requires the ASTRION repository and an exact pinned base commit."
      });
      const saved = await leasedStore.save(blocked, stored.revision);
      result = {
        processed: true,
        taskId,
        status: "blocked",
        snapshot: saved?.snapshot || blocked,
        revision: saved?.revision ?? blocked.revision
      };
      onResult(taskId, "blocked");
    } else {
      stopHeartbeat = startHeartbeat({ store, taskId, workerId, leaseToken: claim.lease_token, onLeaseLost: leaseLost }) || noop;
      if (leaseController.signal.aborted) throw leaseController.signal.reason;

      const audit = await store.get(taskId);
      const recoveryTask = {
        ...stored.snapshot,
        events: Array.isArray(audit?.task_event_history) ? audit.task_event_history : stored.snapshot.events
      };
      const recovery = assessEngineeringRecovery({
        task: recoveryTask,
        taskEventHistoryComplete: audit?.task_event_history_complete === true,
        // A successful atomic claim proves the previous lease was absent or
        // expired before this invocation acquired its new fenced lease.
        lease: null,
        leaseEvents: claim.lease_history,
        leaseHistoryComplete: claim.lease_history_complete === true,
        now: Date.now()
      });
      if (!["resume_prewrite_execution", "finalize_verified_checkpoint", "resume_lifecycle"].includes(recovery.decision)) {
        const blocked = transitionEngineeringTask(stored.snapshot, {
          to: "blocked",
          actor: EXECUTOR_ACTOR,
          message: "E.V.O. recovery supervisor stopped the task: " + String(recovery.reason || recovery.decision).slice(0, 200) + ".",
          evidence: {
            ...(stored.snapshot.result && typeof stored.snapshot.result === "object" ? stored.snapshot.result : {}),
            recovery: {
              decision: recovery.decision,
              reason: recovery.reason,
              ownerMessage: recovery.ownerMessage,
              nextStep: recovery.nextStep,
              attemptHistory: recovery.attemptHistory || null,
              checkpointReason: recovery.checkpointReason || null
            }
          }
        });
        const saved = await leasedStore.save(blocked, stored.revision);
        result = {
          processed: true,
          taskId,
          status: "blocked",
          snapshot: saved?.snapshot || blocked,
          revision: saved?.revision ?? blocked.revision,
          recovery
        };
        onResult(taskId, "blocked");
      } else if (recovery.decision === "resume_lifecycle") {
        if (typeof advanceLifecycle !== "function") {
          result = {
            processed: true, taskId, status: stored.snapshot.state,
            lifecycle: { advanced: false, waiting: true, reason: "lifecycle_adapter_unavailable" },
            recovery
          };
        } else {
          const lifecycle = await advanceLifecycle({
            stored,
            store: leasedStore,
            readStore: store,
            signal: leaseController.signal
          });
          if (leaseController.signal.aborted) throw leaseController.signal.reason;
          result = {
            processed: true,
            taskId,
            status: lifecycle?.task?.state || stored.snapshot.state,
            lifecycle: {
              advanced: lifecycle?.advanced === true,
              waiting: lifecycle?.waiting === true,
              reason: typeof lifecycle?.reason === "string" ? lifecycle.reason : null,
              requiresOwner: lifecycle?.requiresOwner === true
            },
            recovery
          };
        }
        onResult(taskId, result.status);
      } else {
      let baseSha = stored.snapshot.result?.hostedExecution?.baseSha || "";
      if (stored.snapshot.state === "executing") {
        try {
          baseSha = await resolveBaseSha(stored.snapshot.baseRef, { signal: leaseController.signal });
        } catch (error) {
          warn("base_ref_resolution_failed", taskId, String(error?.message || error).slice(0, 200));
        }
      }
      if (leaseController.signal.aborted) throw leaseController.signal.reason;
      const guardedWorkspace = {
        async createWorkspaceTask(args) {
          if (leaseController.signal.aborted) throw leaseController.signal.reason;
          const created = await workspace.createWorkspaceTask(args);
          if (leaseController.signal.aborted) throw leaseController.signal.reason;
          return created;
        },
        async removeWorkspaceTask(args) {
          if (leaseController.signal.aborted) throw leaseController.signal.reason;
          const removed = await workspace.removeWorkspaceTask({ ...args, signal: leaseController.signal });
          if (leaseController.signal.aborted) throw leaseController.signal.reason;
          return removed;
        }
      };
      const guardedRunTests = async args => {
        if (leaseController.signal.aborted) throw leaseController.signal.reason;
        const tested = await runTests({ ...args, signal: leaseController.signal });
        if (leaseController.signal.aborted) throw leaseController.signal.reason;
        return tested;
      };
      const execution = await executeTask({
        stored,
        store: leasedStore,
        workspace: guardedWorkspace,
        runTests: guardedRunTests,
        baseSha,
        nonceFactory,
        signal: leaseController.signal
      });
      result = {
        processed: true,
        taskId,
        status: execution.status,
        execution
      };
      onResult(taskId, execution.status);
      }
    }
  } catch (error) {
    processingError = error;
    throw error;
  } finally {
    try {
      stopHeartbeat();
    } catch (error) {
      warn("task_heartbeat_stop_failed", taskId, String(error?.message || error).slice(0, 200));
    }
    try {
      const released = await store.release(taskId, workerId, claim.lease_token);
      leaseReleased = released === true;
      if (!leaseReleased) warn("task_lease_release_refused", taskId);
    } catch (error) {
      warn("task_lease_release_failed", taskId, String(error?.message || error).slice(0, 200));
      if (!processingError) leaseReleased = false;
    }
  }

  return { ...result, leaseReleased };
}

export const HOSTED_ENGINEERING_WORKER_POLICY = Object.freeze({
  maxTasksPerInvocation: 1,
  advancesNonWritingLifecycleStates: true,
  maxLifecycleClaims: 20,
  codeProposalRequiresExplicitZeroCostProviderConfirmation: true,
  requiresAppendOnlyTaskEventLedger: true,
  requiresExactWorkerLease: true,
  requiresPerClaimLeaseToken: true,
  requiresPinnedBaseSha: true,
  usesCodespaces: false,
  startsBrowser: false,
  retriesWrites: false,
  releasesLeaseInFinally: true
});
