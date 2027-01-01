import { randomBytes } from "node:crypto";
import { executeApprovedEngineeringTask } from "./hosted-engineering-executor.mjs";
import { transitionEngineeringTask } from "./engineering-orchestrator.mjs";
import { startEngineeringTaskHeartbeat } from "./engineering-lease.mjs";
import { assessEngineeringRecovery } from "./recovery-supervisor.mjs";
import { isVilforgeEngineeringTask } from "./vilforge-continuum.mjs";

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
  missionStore = null,
  startHeartbeat = startEngineeringTaskHeartbeat,
  executeTask = executeApprovedEngineeringTask,
  assessRecovery = assessEngineeringRecovery,
  nonceFactory = () => randomBytes(16).toString("hex"),
  onResult = noop,
  onWarning = noop
} = {}) {
  if (!store || typeof store.claimNext !== "function" ||
      typeof store.save !== "function" || typeof store.release !== "function" || typeof store.getLeaseHistory !== "function" ||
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


  let leaseHistory;
  try {
    leaseHistory = await store.getLeaseHistory(taskId);
  } catch (error) {
    await store.release(taskId, workerId, claim.lease_token).catch(() => false);
    throw error;
  }
  let recovery;
  try {
    recovery = assessRecovery({
      task: stored.snapshot,
      lease: null,
      leaseEvents: leaseHistory.events,
      leaseHistoryComplete: leaseHistory.complete,
      now: Date.now()
    });
  } catch (error) {
    await store.release(taskId, workerId, claim.lease_token).catch(() => false);
    throw error;
  }
  if (recovery.decision === "owner_review") {
    try {
      const blocked = transitionEngineeringTask(stored.snapshot, {
        to: "blocked",
        actor: "evo-hosted-recovery-supervisor",
        message: String(recovery.ownerMessage || recovery.reason || "Recovery requires owner review.").slice(0, 1800),
        evidence: {
          ...(stored.snapshot.result && typeof stored.snapshot.result === "object" && !Array.isArray(stored.snapshot.result)
            ? stored.snapshot.result : {}),
          recovery: { decision: recovery.decision, reason: recovery.reason, automaticWriteReplay: false }
        }
      });
      const saved = await store.save(blocked, stored.revision, { workerId, leaseToken: claim.lease_token });
      const released = await store.release(taskId, workerId, claim.lease_token);
      return {
        processed: true, taskId, status: "blocked",
        snapshot: saved?.snapshot || blocked,
        revision: saved?.revision ?? blocked.revision,
        leaseReleased: released === true,
        recovery
      };
    } catch (error) {
      await store.release(taskId, workerId, claim.lease_token).catch(() => false);
      throw error;
    }
  }
  if (recovery.decision === "stop" && ["executing", "testing"].includes(stored.snapshot.state)) {
    try {
      const blocked = transitionEngineeringTask(stored.snapshot, {
        to: "blocked",
        actor: "evo-hosted-recovery-supervisor",
        message: String(recovery.ownerMessage || recovery.reason || "Recovery evidence could not be verified.").slice(0, 1800),
        evidence: {
          ...(stored.snapshot.result && typeof stored.snapshot.result === "object" && !Array.isArray(stored.snapshot.result)
            ? stored.snapshot.result : {}),
          recovery: { decision: "stop", reason: recovery.reason, automaticWriteReplay: false }
        }
      });
      const saved = await store.save(blocked, stored.revision, { workerId, leaseToken: claim.lease_token });
      const released = await store.release(taskId, workerId, claim.lease_token);
      return {
        processed: true, taskId, status: "blocked",
        snapshot: saved?.snapshot || blocked,
        revision: saved?.revision ?? blocked.revision,
        leaseReleased: released === true,
        recovery
      };
    } catch (error) {
      await store.release(taskId, workerId, claim.lease_token).catch(() => false);
      throw error;
    }
  }
  if (!["resume_prewrite_execution", "finalize_verified_checkpoint"].includes(recovery.decision)) {
    const released = await store.release(taskId, workerId, claim.lease_token);
    return {
      processed: true, taskId, status: "blocked",
      leaseReleased: released === true,
      recovery
    };
  }

  if (isVilforgeEngineeringTask(stored.snapshot)) {
    let missionReady = false;
    try { missionReady = Boolean(missionStore && await missionStore.probe()); }
    catch (error) { onWarning("vilforge_mission_store_unavailable", taskId, String(error?.message || error).slice(0, 180)); }
    if (!missionReady) {
      const blocked = transitionEngineeringTask(stored.snapshot, {
        to: "blocked",
        actor: "evo-vilforge-continuum-guard",
        message: "VILFORGE execution is blocked because the canonical CONTINUUM vehicle mission ledger is unavailable or its migration is not verified. No workspace write was attempted."
      });
      const saved = await store.save(blocked, stored.revision, { workerId, leaseToken: claim.lease_token });
      const released = await store.release(taskId, workerId, claim.lease_token);
      return {
        processed: true, taskId, status: "blocked",
        snapshot: saved?.snapshot || blocked,
        revision: saved?.revision ?? blocked.revision,
        leaseReleased: released === true,
        blockedBy: "vilforge_continuum_mission_store"
      };
    }
  }

  const leasedStore = {
    save: (snapshot, expectedRevision) => store.save(snapshot, expectedRevision, { workerId, leaseToken: claim.lease_token }),
    missionStore
  };
  const leaseController = new AbortController();
  const leaseLost = reason => {
    if (!leaseController.signal.aborted) {
      leaseController.abort(reason instanceof Error ? reason : new Error("Hosted engineering task lease was lost."));
      onWarning("task_lease_lost", taskId, String(reason?.message || reason || "lease heartbeat failed").slice(0, 200));
    }
  };
  let stopHeartbeat = noop;
  let result;
  let leaseReleased = false;
  let processingError = null;
  try {
    if (stored.snapshot.repository !== REPOSITORY || !validSha(stored.snapshot.proposalBaseSha || stored.snapshot.baseSha)) {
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
      let baseSha = stored.snapshot.state === "testing"
        ? (stored.snapshot.result?.hostedExecution?.baseSha || stored.snapshot.proposalBaseSha || stored.snapshot.baseSha || "")
        : "";
      if (stored.snapshot.state === "executing") {
        try {
          baseSha = await resolveBaseSha(stored.snapshot.baseRef, { signal: leaseController.signal });
        } catch (error) {
          onWarning("base_ref_resolution_failed", taskId, String(error?.message || error).slice(0, 200));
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
        missionStore,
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
        recovery,
        execution
      };
      onResult(taskId, execution.status);
    }
  } catch (error) {
    processingError = error;
    throw error;
  } finally {
    stopHeartbeat();
    try {
      const released = await store.release(taskId, workerId, claim.lease_token);
      leaseReleased = released === true;
      if (!leaseReleased) onWarning("task_lease_release_refused", taskId);
    } catch (error) {
      onWarning("task_lease_release_failed", taskId, String(error?.message || error).slice(0, 200));
      if (!processingError) leaseReleased = false;
    }
  }

  return { ...result, leaseReleased };
}

export const HOSTED_ENGINEERING_WORKER_POLICY = Object.freeze({
  maxTasksPerInvocation: 1,
  requiresExactWorkerLease: true,
  requiresPerClaimLeaseToken: true,
  requiresPinnedBaseSha: true,
  usesCodespaces: false,
  startsBrowser: false,
  retriesWrites: false,
  releasesLeaseInFinally: true
});
