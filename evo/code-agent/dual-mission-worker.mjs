import { summarizeVilforgeThroughput } from "./vilforge-throughput-metrics.mjs";
import {
  claimRunnableTasks, checkpointSprintTask, completeSprintTask, renewSprintTaskLease,
  transitionSprintTask, verifySprintCheckpoint, verifyPersistedSprintCompletionReceipts
} from "./dual-mission-runtime.mjs";

const ACTIVE = new Set(["leased", "running"]);
function required(value, label, max = 128) {
  if (typeof value !== "string" || !value.trim() || value.length > max) throw new Error(label + " is missing or invalid.");
  return value.trim();
}
function clone(value) { return structuredClone(value); }
function isCurrentLease(task, workerId, leaseToken, now) {
  return Boolean(task && task.lease && ACTIVE.has(task.status) && task.lease.workerId === workerId &&
    task.lease.token === leaseToken && task.lease.expiresAt > now);
}
function isConflict(error) {
  const message = String(error?.message || error).toLowerCase();
  return error?.statusCode === 409 || message.includes("revision conflict") ||
    message.includes("serialization failure") || message.includes("40001");
}

export function createDualMissionWorker({
  store, workerId, ownerId, handlers, capabilityRegistry, guardianAuditStore,
  guardianReviewer,
  maxClaims = 2, leaseMs = 120_000, conflictRetries = 3, clock = () => Date.now()
} = {}) {
  const worker = required(workerId, "DMP worker ID");
  const owner = required(ownerId, "DMP owner UUID");
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(owner)) throw new Error("DMP worker owner must be a UUID.");
  if (!store || typeof store.get !== "function" || typeof store.save !== "function") throw new Error("A persistent DMP sprint store is required.");
  if (typeof guardianReviewer !== "function") throw new Error("DMP worker requires an independent GUARDIAN review function.");
  if (!handlers || typeof handlers !== "object" || Array.isArray(handlers)) throw new Error("An explicit DMP task-handler registry is required.");
  if (!capabilityRegistry || capabilityRegistry.schemaVersion !== 1 || !Array.isArray(capabilityRegistry.agents)) throw new Error("A live DMP capability registry is required.");
  if (capabilityRegistry.agents.some(agent => !agent || typeof agent.role !== "string" || typeof agent.implemented !== "boolean" || typeof agent.runnable !== "boolean" || (agent.runnable && !agent.implemented))) throw new Error("DMP capability registry contains an invalid agent record.");
  if (!Number.isInteger(maxClaims) || maxClaims < 1 || maxClaims > 16) throw new Error("DMP worker claim limit is invalid.");
  if (!Number.isInteger(conflictRetries) || conflictRetries < 1 || conflictRetries > 5) throw new Error("DMP conflict retry limit is invalid.");
  if (!Number.isFinite(leaseMs) || leaseMs < 1000 || leaseMs > 15 * 60_000) throw new Error("DMP worker lease duration is invalid.");
  if (typeof clock !== "function") throw new Error("DMP worker clock must be an injectable function.");

  async function persistTaskMutation(sprintId, taskId, leaseToken, now, mutate) {
    for (let attempt = 0; attempt < conflictRetries; attempt++) {
      const row = await store.get(sprintId, owner);
      const task = row?.snapshot?.tasks?.find(item => item.taskId === taskId);
      const leaseNow = Math.max(now, clock());
      if (!Number.isFinite(leaseNow) || !isCurrentLease(task, worker, leaseToken, leaseNow)) {
        return { status: task?.status ?? "missing", persisted: false, reason: "lease_no_longer_owned" };
      }
      const next = await mutate(row.snapshot, task, leaseNow);
      try {
        const saved = await store.save(next, row.revision, owner);
        const updatedTask = next.tasks.find(item => item.taskId === taskId);
        return {
          status: updatedTask.status,
          persisted: true,
          revision: saved?.revision ?? next.revision,
          leaseExpiresAt: updatedTask.lease?.expiresAt ?? null
        };
      } catch (error) {
        if (!isConflict(error) || attempt === conflictRetries - 1) throw error;
      }
    }
    throw new Error("DMP sprint update exhausted its bounded conflict retries.");
  }

  async function executeClaim(sprintId, claim, now) {
    const row = await store.get(sprintId, owner);
    const task = row?.snapshot?.tasks?.find(item => item.taskId === claim.taskId);
    const leaseNow = Math.max(now, clock());
    if (!Number.isFinite(leaseNow) || !isCurrentLease(task, worker, claim.lease.token, leaseNow)) {
      return { taskId: claim.taskId, track: claim.track, status: task?.status ?? "missing", outcome: "skipped_stale_lease" };
    }
    if (task.track === "agent_improvement") {
      const agent = capabilityRegistry.agents.find(item => item.role === task.agentRole);
      if (!agent || !agent.implemented || !agent.runnable) {
        const saved = await persistTaskMutation(sprintId, task.taskId, claim.lease.token, now, snapshot =>
          transitionSprintTask(snapshot, {
            taskId: task.taskId, workerId: worker, leaseToken: claim.lease.token,
            to: "blocked", message: "Mission B skipped a documented-only or non-runnable agent: " + task.agentRole + ".", now
          }));
        return { taskId: task.taskId, track: task.track, status: saved.status, outcome: "blocked_agent_not_runnable" };
      }
    }
    const workstreamKey = task.payload?.workstreamKey;
    const handler = workstreamKey
      ? handlers["workstream:" + workstreamKey]
      : handlers[task.kind];
    if (typeof handler !== "function") {
      const saved = await persistTaskMutation(sprintId, task.taskId, claim.lease.token, now, snapshot =>
        transitionSprintTask(snapshot, {
          taskId: task.taskId, workerId: worker, leaseToken: claim.lease.token,
          to: "blocked", message: workstreamKey
              ? "No registered handler for Mission-B workstream " + workstreamKey + "."
              : "No registered handler for task kind " + task.kind + ".", now
        }));
      return { taskId: task.taskId, track: task.track, status: saved.status, outcome: "blocked_no_handler" };
    }

    try {
      const result = await handler(Object.freeze(clone(task)), Object.freeze({
        workerId: worker, ownerId: owner, sprintId, checkpoint: clone(task.checkpoint),
        verifyCheckpoint: () => verifySprintCheckpoint(task),
        heartbeat: () => persistTaskMutation(sprintId, task.taskId, claim.lease.token, now,
          (snapshot, _currentTask, leaseNow) => renewSprintTaskLease(snapshot, {
            taskId: task.taskId, workerId: worker, leaseToken: claim.lease.token,
            leaseMs, now: leaseNow
          }))
      }));
      if (!result || typeof result !== "object" || Array.isArray(result)) throw new Error("DMP handler returned an invalid result.");
      if (result.status === "checkpointed") {
        const saved = await persistTaskMutation(sprintId, task.taskId, claim.lease.token, now, snapshot =>
          checkpointSprintTask(snapshot, {
            taskId: task.taskId, workerId: worker, leaseToken: claim.lease.token,
            checkpoint: result.checkpoint, now
          }));
        return { taskId: task.taskId, track: task.track, status: saved.status, outcome: saved.persisted ? "checkpointed" : "skipped_stale_lease" };
      }
      if (result.status === "completed") {
        if (!guardianAuditStore) throw new Error("DMP GUARDIAN audit store is unavailable; completion is blocked.");
        // A long-running handler may return after its lease expires. Re-read
        // ownership before GUARDIAN appends a completion-review receipt, so
        // an already-expired worker cannot create an orphan audit entry for
        // work it no longer owns. The post-audit CAS still rechecks the lease.
        const latest = await store.get(sprintId, owner);
        const latestTask = latest?.snapshot?.tasks?.find(item => item.taskId === task.taskId);
        const guardianNow = Math.max(now, clock());
        if (!Number.isFinite(guardianNow) || !isCurrentLease(latestTask, worker, claim.lease.token, guardianNow)) {
          return { taskId: task.taskId, track: task.track, status: latestTask?.status ?? "missing", outcome: "skipped_stale_lease" };
        }
        const guardianReceipt = await guardianReviewer({ task, evidence: result.evidence, auditStore: guardianAuditStore, sprintId });
        const saved = await persistTaskMutation(sprintId, task.taskId, claim.lease.token, now, snapshot =>
          completeSprintTask(snapshot, {
            taskId: task.taskId, workerId: worker, leaseToken: claim.lease.token,
            evidence: result.evidence, guardianReceipt, auditStore: guardianAuditStore,
            message: result.message, now
          }));
        return { taskId: task.taskId, track: task.track, status: saved.status, outcome: saved.persisted ? "completed_guardian_verified" : "skipped_stale_lease" };
      }
      if (result.status === "running" || result.status === "blocked" || result.status === "failed") {
        const saved = await persistTaskMutation(sprintId, task.taskId, claim.lease.token, now, snapshot =>
          transitionSprintTask(snapshot, {
            taskId: task.taskId, workerId: worker, leaseToken: claim.lease.token,
            to: result.status, message: result.message || ("Handler returned " + result.status + "."), evidence: result.evidence ?? null, now
          }));
        return { taskId: task.taskId, track: task.track, status: saved.status, outcome: saved.persisted ? result.status : "skipped_stale_lease" };
      }
      throw new Error("DMP handler returned an unsupported status.");
    } catch (error) {
      const message = String(error?.message || error).slice(0, 500);
      try {
        const saved = await persistTaskMutation(sprintId, task.taskId, claim.lease.token, now, snapshot =>
          transitionSprintTask(snapshot, {
            taskId: task.taskId, workerId: worker, leaseToken: claim.lease.token,
            to: "blocked", message: "GUARDIAN or task handler blocked completion: " + message, now
          }));
        return { taskId: task.taskId, track: task.track, status: saved.status, outcome: "blocked", reason: message };
      } catch (persistError) {
        return { taskId: task.taskId, track: task.track, status: "unverified", outcome: "persistence_blocked", reason: String(persistError?.message || persistError).slice(0, 300) };
      }
    }
  }

  return Object.freeze({
    async runSprint(sprintId, { now = Date.now() } = {}) {
      const id = required(sprintId, "DMP sprint ID", 64);
      if (!Number.isFinite(now)) throw new Error("DMP worker clock value is invalid.");
      const claimNow = Math.max(now, clock());
      if (!Number.isFinite(claimNow)) throw new Error("DMP worker clock returned an invalid value.");
      let row = await store.get(id, owner);
      await verifyPersistedSprintCompletionReceipts(row.snapshot, guardianAuditStore);
      let claims = row.snapshot.tasks
        .filter(task => isCurrentLease(task, worker, task.lease?.token, claimNow))
        .slice(0, maxClaims)
        .map(task => ({ taskId: task.taskId, track: task.track, lease: clone(task.lease), checkpoint: clone(task.checkpoint) }));

      if (claims.length === 0) {
        const scheduled = claimRunnableTasks(row.snapshot, { workerId: worker, now: claimNow, leaseMs, maxClaims });
        if (!scheduled.changed) {
          return { sprintId: id, claimed: 0, completed: 0, recoveredExpiredLeases: 0, outcomes: [], revision: row.revision, throughput: summarizeVilforgeThroughput(row.snapshot) };
        }
        try {
          const saved = await store.save(scheduled.sprint, row.revision, owner);
          row = saved?.snapshot ? saved : { ...row, snapshot: scheduled.sprint, revision: scheduled.sprint.revision };
          claims = scheduled.claimed;
          if (claims.length === 0) {
            return { sprintId: id, claimed: 0, completed: 0, recoveredExpiredLeases: scheduled.recoveredExpiredLeases, outcomes: [], revision: row.revision, throughput: summarizeVilforgeThroughput(row.snapshot) };
          }
        } catch (error) {
          if (!isConflict(error)) throw error;
          row = await store.get(id, owner);
          claims = row.snapshot.tasks
            .filter(task => isCurrentLease(task, worker, task.lease?.token, claimNow))
            .slice(0, maxClaims)
            .map(task => ({ taskId: task.taskId, track: task.track, lease: clone(task.lease), checkpoint: clone(task.checkpoint) }));
          if (claims.length === 0) return { sprintId: id, claimed: 0, completed: 0, outcomes: [], revision: row.revision, conflictRecovered: true, throughput: summarizeVilforgeThroughput(row.snapshot) };
        }
      }

      const outcomes = await Promise.all(claims.map(claim => executeClaim(id, claim, now)));
      const finalRow = await store.get(id, owner);
      return {
        sprintId: id,
        claimed: claims.length,
        completed: outcomes.filter(item => item.outcome === "completed_guardian_verified").length,
        outcomes,
        revision: finalRow.revision,
        throughput: summarizeVilforgeThroughput(finalRow.snapshot)
      };
    }
  });
}

export const DMP_WORKER_POLICY = Object.freeze({
  maxConcurrency: 16,
  maxConflictRetries: 5,
  maxLeaseRenewals: 20,
  handlerHeartbeat: true,
  requiresPersistentStore: true,
  requiresIndependentGuardianAuditStore: true,
  requiresLiveCapabilityRegistry: true,
  parallelTaskExecution: true,
  noPrivilegedRepositoryOperations: true
});

export function selectFairActiveDmpSprintRows(rows, limit = 5) {
  if (!Array.isArray(rows)) throw new Error("Active DMP sprint rows must be an array.");
  if (!Number.isInteger(limit) || limit < 1 || limit > 10) {
    throw new Error("DMP recovery batch must be between 1 and 10 sprints.");
  }
  // listActive is oldest-first. Keep that order within each owner, but take
  // one sprint per owner per pass so a busy tenant cannot occupy the whole
  // bounded recovery batch while another tenant waits.
  const ownerQueues = new Map();
  for (const row of rows) {
    const ownerId = row?.requested_by;
    if (!row?.snapshot?.sprintId || ownerId !== row.snapshot.ownerId ||
        typeof ownerId !== "string" || !ownerId.trim()) continue;
    if (!ownerQueues.has(ownerId)) ownerQueues.set(ownerId, []);
    ownerQueues.get(ownerId).push(row);
  }
  const owners = [...ownerQueues.keys()];
  const selected = [];
  while (selected.length < limit) {
    let addedThisPass = false;
    for (const ownerId of owners) {
      if (selected.length >= limit) break;
      const next = ownerQueues.get(ownerId).shift();
      if (next) {
        selected.push(next);
        addedThisPass = true;
      }
    }
    if (!addedThisPass) break;
  }
  return selected;
}

export async function runActiveDmpSprints({
  store, workerId, handlers, capabilityRegistry, guardianAuditStore,
  guardianReviewer, maxSprintsPerCycle = 5, maxConcurrentSprints = 2,
  maxClaims = 2, leaseMs = 120_000, now = Date.now()
} = {}) {
  if (!store || typeof store.listActive !== "function") throw new Error("Persistent active-sprint listing is required for DMP recovery.");
  if (typeof guardianReviewer !== "function") throw new Error("DMP recovery requires an independent GUARDIAN review process.");
  if (!Number.isInteger(maxSprintsPerCycle) || maxSprintsPerCycle < 1 || maxSprintsPerCycle > 10) {
    throw new Error("DMP recovery batch must be between 1 and 10 sprints.");
  }
  if (!Number.isInteger(maxConcurrentSprints) || maxConcurrentSprints < 1 || maxConcurrentSprints > 4) {
    throw new Error("DMP concurrent sprint limit must be between 1 and 4.");
  }
  const rows = selectFairActiveDmpSprintRows(await store.listActive(50), maxSprintsPerCycle);
  const outcomes = new Array(rows.length);
  let nextIndex = 0;
  // Preserve fair oldest-first admission while allowing a small bounded number
  // of independent sprints to progress concurrently. Per-sprint claim limits
  // still bound task fan-out; CAS leases and GUARDIAN receipts remain required.
  async function runNext() {
    while (true) {
      const index = nextIndex++;
      if (index >= rows.length) return;
      const row = rows[index];
      if (!row?.snapshot?.sprintId || row.requested_by !== row.snapshot.ownerId) continue;
      const worker = createDualMissionWorker({
        store, workerId, ownerId: row.requested_by, handlers, capabilityRegistry, guardianAuditStore,
        guardianReviewer, maxClaims, leaseMs
      });
      try {
        outcomes[index] = await worker.runSprint(row.snapshot.sprintId, { now });
      } catch (error) {
        outcomes[index] = {
          sprintId: row.snapshot.sprintId,
          status: "blocked",
          reason: String(error?.message || error).slice(0, 300)
        };
      }
    }
  }
  await Promise.all(Array.from({ length: Math.min(maxConcurrentSprints, rows.length) }, () => runNext()));
  const completedOutcomes = outcomes.filter(Boolean);
  return { scanned: rows.length, processed: completedOutcomes.length, outcomes: completedOutcomes };
}

