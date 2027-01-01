import { createHash } from "node:crypto";
import { verifyDmpGuardianReceipt } from "../security/dmp-guardian.mjs";

const TRACKS = new Set(["founder_delivery", "agent_improvement"]);
const TASK_STATES = new Set(["queued", "leased", "running", "checkpointed", "completed", "blocked", "failed"]);
const ID = /^[a-z0-9][a-z0-9-]{7,63}$/;
const HASH = /^[a-f0-9]{64}$/;
const MAX_TASKS = 200;
const MAX_CLAIMS = 16;
const MAX_EVENTS = 1000;
const MAX_LEASE_RENEWALS = 20;

function required(value, label, max = 1000) {
  if (typeof value !== "string" || !value.trim() || value.length > max) throw new Error(label + " is missing or invalid.");
  return value.trim();
}
function clone(value) { return structuredClone(value); }
function uniqueStrings(values, label, max = 40) {
  if (!Array.isArray(values) || values.length > max) throw new Error(label + " must be a bounded array.");
  const result = values.map(value => required(value, label, 240));
  if (new Set(result).size !== result.length) throw new Error(label + " must not contain duplicates.");
  return result;
}
function hash(value) { return createHash("sha256").update(JSON.stringify(value)).digest("hex"); }

function normalizeTask(task, track, now) {
  if (!task || typeof task !== "object" || Array.isArray(task)) throw new Error("Each sprint task must be an object.");
  const taskId = required(task.taskId, "Task ID", 64);
  if (!ID.test(taskId)) throw new Error("Task ID must be a stable lowercase slug.");
  const dependencies = uniqueStrings(task.dependencies ?? [], "Task dependencies");
  const resourceClaims = uniqueStrings(task.resourceClaims ?? [], "Resource claims");
  const kind = required(task.kind ?? "manual", "Task kind", 40);
  if (!/^[a-z][a-z0-9_]{1,39}$/.test(kind)) throw new Error("Task kind must be a lowercase handler slug.");
  const payload = task.payload ?? {};
  if (!payload || typeof payload !== "object" || Array.isArray(payload) || Buffer.byteLength(JSON.stringify(payload), "utf8") > 64_000) {
    throw new Error("Task payload must be a structured object no larger than 64 KB.");
  }
  const maxAttempts = task.maxAttempts ?? 2;
  if (!Number.isInteger(maxAttempts) || maxAttempts < 1 || maxAttempts > 5) throw new Error("Task maxAttempts must be between 1 and 5.");
  return {
    taskId,
    track,
    objective: required(task.objective, "Task objective"),
    kind,
    payload: clone(payload),
    agentRole: required(task.agentRole ?? (track === "founder_delivery" ? "ORCHESTRATOR" : "UNASSIGNED"), "Agent role", 80),
    dependencies,
    resourceClaims,
    baseCommit: task.baseCommit ?? null,
    status: "queued",
    attempts: 0,
    maxAttempts,
    lease: null,
    checkpoint: null,
    guardianReceipt: null,
    artifactRefs: [],
    testEvidence: [],
    createdAt: now,
    updatedAt: now,
    events: [{ type: "created", at: now, actor: "orchestrator", detail: "Task entered the " + track + " track." }]
  };
}

function assertAcyclic(tasks) {
  const byId = new Map(tasks.map(task => [task.taskId, task]));
  for (const task of tasks) for (const dependency of task.dependencies) {
    if (!byId.has(dependency)) throw new Error("Unknown dependency " + dependency + " for " + task.taskId + ".");
    if (dependency === task.taskId) throw new Error("A task cannot depend on itself.");
  }
  const visiting = new Set(), visited = new Set();
  function visit(id) {
    if (visiting.has(id)) throw new Error("Sprint task dependencies contain a cycle.");
    if (visited.has(id)) return;
    visiting.add(id);
    for (const dep of byId.get(id).dependencies) visit(dep);
    visiting.delete(id);
    visited.add(id);
  }
  for (const task of tasks) visit(task.taskId);
}

function event(task, type, at, actor, detail) {
  task.events.push({ type, at, actor, detail });
  if (task.events.length > MAX_EVENTS) task.events = task.events.slice(-MAX_EVENTS);
  task.updatedAt = at;
}

function active(task) { return task.status === "leased" || task.status === "running"; }
function dependenciesComplete(task, byId) { return task.dependencies.every(id => byId.get(id)?.status === "completed"); }

function releaseExpiredLeases(sprint, now) {
  let recovered = 0;
  for (const task of sprint.tasks) {
    if (!active(task) || !task.lease || task.lease.expiresAt > now) continue;
    const worker = task.lease.workerId;
    task.lease = null;
    recovered++;
    if (task.attempts >= task.maxAttempts) {
      task.status = "blocked";
      event(task, "lease_expired_blocked", now, "orchestrator", "Lease expired after the bounded retry budget; manual review required.");
    } else {
      task.status = task.checkpoint ? "checkpointed" : "queued";
      event(task, "lease_expired_requeued", now, "orchestrator", "Expired lease released from " + worker + "; verified checkpoint retained.");
    }
  }
  return recovered;
}

function canClaim(task, byId, activeClaims, now) {
  if (!["queued", "checkpointed"].includes(task.status) || !dependenciesComplete(task, byId)) return false;
  if (task.status === "checkpointed" && Number.isFinite(task.checkpoint?.data?.retryAfter) && task.checkpoint.data.retryAfter > now) return false;
  const claims = new Set(task.resourceClaims);
  return !activeClaims.some(activeTask => activeTask.resourceClaims.some(resource => claims.has(resource)));
}

function assertSprint(sprint) {
  if (!sprint || sprint.schemaVersion !== 1 || !Array.isArray(sprint.tasks) || !Array.isArray(sprint.events)) throw new Error("A valid DMP sprint snapshot is required.");
  if (!Number.isInteger(sprint.revision) || sprint.revision < 0) throw new Error("Sprint revision is invalid.");
  if (!Number.isInteger(sprint.maxConcurrency) || sprint.maxConcurrency < 1 || sprint.maxConcurrency > MAX_CLAIMS) throw new Error("Sprint concurrency is invalid.");
  const ids = new Set();
  for (const task of sprint.tasks) {
    if (!ID.test(task.taskId) || ids.has(task.taskId) || !TRACKS.has(task.track) || !TASK_STATES.has(task.status)) throw new Error("Sprint contains an invalid or duplicate task.");
    if (task.status === "completed" && (!task.guardianReceipt ||
        task.guardianReceipt.schemaVersion !== 1 || task.guardianReceipt.sprintId !== sprint.sprintId ||
        task.guardianReceipt.taskId !== task.taskId || task.guardianReceipt.track !== task.track ||
        !HASH.test(task.guardianReceipt.auditRecordHash || ""))) {
      throw new Error("A completed DMP task must retain its task-bound GUARDIAN audit receipt.");
    }
    ids.add(task.taskId);
  }
  assertAcyclic(sprint.tasks);
}

export function createDualMissionSprint({
  sprintId, founderMission, agentImprovementMission, ownerId = founderMission?.requestedBy ?? null, maxConcurrency = 2,
  primaryReservedSlots = 1, createdAt = new Date().toISOString()
}) {
  const id = required(sprintId, "Sprint ID", 64);
  if (!ID.test(id)) throw new Error("Sprint ID must be a stable lowercase slug.");
  if (!Number.isInteger(maxConcurrency) || maxConcurrency < 1 || maxConcurrency > MAX_CLAIMS) throw new Error("maxConcurrency must be between 1 and 16.");
  if (!Number.isInteger(primaryReservedSlots) || primaryReservedSlots < 1 || primaryReservedSlots >= maxConcurrency && maxConcurrency > 1) {
    throw new Error("At least one primary slot is required and maintenance capacity must remain when concurrency exceeds one.");
  }
  if (!founderMission || !agentImprovementMission) throw new Error("Both DMP missions are required.");
  if (ownerId !== null && (typeof ownerId !== "string" || !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(ownerId))) throw new Error("DMP owner ID must be a valid UUID.");
  const founderId = required(founderMission.missionId, "Founder mission ID", 64);
  const improvementId = required(agentImprovementMission.missionId, "Agent-improvement mission ID", 64);
  if (!ID.test(founderId) || !ID.test(improvementId) || founderId === improvementId) throw new Error("Mission IDs must be distinct stable slugs.");
  const tasks = [
    ...(founderMission.tasks ?? []).map(task => normalizeTask(task, "founder_delivery", createdAt)),
    ...(agentImprovementMission.tasks ?? []).map(task => normalizeTask(task, "agent_improvement", createdAt))
  ];
  if (tasks.length < 1 || tasks.length > MAX_TASKS) throw new Error("A sprint must contain 1–200 tasks.");
  if (!tasks.some(task => task.track === "founder_delivery")) throw new Error("Founder delivery requires at least one task.");
  if (!tasks.some(task => task.track === "agent_improvement")) throw new Error("Agent improvement requires at least one task.");
  const ids = new Set();
  for (const task of tasks) {
    if (ids.has(task.taskId)) throw new Error("Task IDs must be globally unique across both missions.");
    ids.add(task.taskId);
  }
  assertAcyclic(tasks);
  const rotationCursor = agentImprovementMission.rotationCursor ?? 0;
  if (!Number.isInteger(rotationCursor) || rotationCursor < 0 || rotationCursor > 10000) throw new Error("Agent-improvement rotation cursor is invalid.");
  return {
    schemaVersion: 1,
    sprintId: id,
    revision: 0,
    createdAt,
    updatedAt: createdAt,
    maxConcurrency,
    primaryReservedSlots,
    ownerId,
    missionIds: { founder: founderId, agentImprovement: improvementId },
    agentImprovementSelection: {
      selectedRole: agentImprovementMission.selectedRole ?? null,
      skippedRoles: clone(agentImprovementMission.skippedRoles ?? []),
      registryRevision: agentImprovementMission.registryRevision ?? null
    },
    rotationCursor,
    tasks,
    events: [{ type: "sprint_created", at: createdAt, actor: "orchestrator", detail: "Both DMP missions initialized; founder capacity reserved." }]
  };
}

export function claimRunnableTasks(snapshot, { workerId, now = Date.now(), leaseMs = 60_000, maxClaims = MAX_CLAIMS } = {}) {
  assertSprint(snapshot);
  const worker = required(workerId, "Worker ID", 128);
  if (!Number.isFinite(now) || !Number.isFinite(leaseMs) || leaseMs < 1000 || leaseMs > 15 * 60_000) throw new Error("Lease timing is invalid.");
  if (!Number.isInteger(maxClaims) || maxClaims < 1 || maxClaims > MAX_CLAIMS) throw new Error("maxClaims is invalid.");
  const next = clone(snapshot);
  const recoveredExpiredLeases = releaseExpiredLeases(next, now);
  const byId = new Map(next.tasks.map(task => [task.taskId, task]));
  const activeTasks = next.tasks.filter(active);
  let capacity = Math.min(next.maxConcurrency - activeTasks.length, maxClaims);
  const claimed = [];
  const founderActive = activeTasks.filter(task => task.track === "founder_delivery").length;
  const founderCandidates = next.tasks.filter(task => task.track === "founder_delivery" && canClaim(task, byId, activeTasks, now));
  const improvementCandidates = next.tasks.filter(task => task.track === "agent_improvement" && canClaim(task, byId, activeTasks, now));

  // Founder delivery always owns its reserved slot. Maintenance can use only
  // spare capacity, and cannot occupy the final reserved slot while founder
  // work is waiting and runnable.
  const reserve = Math.min(next.primaryReservedSlots, next.maxConcurrency);
  const founderNeed = Math.max(0, reserve - founderActive);
  const founderClaims = Math.min(capacity, founderNeed, founderCandidates.length);
  for (const task of founderCandidates) {
    if (claimed.filter(item => item.track === "founder_delivery").length >= founderClaims || !canClaim(task, byId, activeTasks, now)) continue;
    task.status = "leased";
    task.attempts += 1;
    task.lease = { workerId: worker, claimedAt: now, expiresAt: now + leaseMs, renewals: 0, token: hash({ sprintId: next.sprintId, taskId: task.taskId, worker, attempt: task.attempts, now }) };
    event(task, "leased", now, worker, "Founder mission reserved capacity claimed.");
    activeTasks.push(task); claimed.push(task); capacity--;
  }

  const founderWaiting = next.tasks.some(task => task.track === "founder_delivery" && ["queued", "checkpointed"].includes(task.status));
  const spareForMaintenance = founderWaiting ? Math.max(0, capacity - Math.max(0, reserve - next.tasks.filter(task => task.track === "founder_delivery" && active(task)).length)) : capacity;
  const maintenanceSlots = Math.min(capacity, spareForMaintenance);
  const ordered = improvementCandidates.length
    ? improvementCandidates.slice().sort((a, b) => {
        const roles = [...new Set(improvementCandidates.map(item => item.agentRole))].sort();
        const ai = (roles.indexOf(a.agentRole) - next.rotationCursor + roles.length) % roles.length;
        const bi = (roles.indexOf(b.agentRole) - next.rotationCursor + roles.length) % roles.length;
        return ai - bi || a.taskId.localeCompare(b.taskId);
      })
    : [];
  for (const task of ordered) {
    if (claimed.filter(item => item.track === "agent_improvement").length >= maintenanceSlots || !canClaim(task, byId, activeTasks, now)) continue;
    task.status = "leased";
    task.attempts += 1;
    task.lease = { workerId: worker, claimedAt: now, expiresAt: now + leaseMs, renewals: 0, token: hash({ sprintId: next.sprintId, taskId: task.taskId, worker, attempt: task.attempts, now }) };
    event(task, "leased", now, worker, "Agent-improvement mission claimed spare capacity.");
    activeTasks.push(task); claimed.push(task); capacity--;
  }

  const changed = claimed.length > 0 || recoveredExpiredLeases > 0;
  if (changed) {
    next.revision += 1;
    next.updatedAt = new Date(now).toISOString();
    if (recoveredExpiredLeases) next.events.push({ type: "leases_recovered", at: new Date(now).toISOString(), actor: "orchestrator", detail: "Recovered " + recoveredExpiredLeases + " expired lease(s)." });
    if (claimed.length) next.events.push({ type: "tasks_claimed", at: new Date(now).toISOString(), actor: worker, detail: "Claimed " + claimed.length + " bounded task(s)." });
  }
  return {
    sprint: next,
    claimed: claimed.map(task => ({ taskId: task.taskId, track: task.track, lease: clone(task.lease), checkpoint: clone(task.checkpoint) })),
    recoveredExpiredLeases,
    changed
  };
}

/**
 * Extend a current task lease from inside its handler. Renewals are bounded so
 * a worker cannot retain a task forever; a retry receives a fresh allowance.
 */
export function renewSprintTaskLease(snapshot, {
  taskId, workerId, leaseToken, leaseMs = 120_000, now = Date.now()
} = {}) {
  assertSprint(snapshot);
  const worker = required(workerId, "Worker ID", 128);
  if (!Number.isFinite(now) || !Number.isInteger(leaseMs) || leaseMs < 1000 || leaseMs > 15 * 60_000) {
    throw new Error("Lease renewal timing is invalid.");
  }
  const next = clone(snapshot);
  const task = next.tasks.find(item => item.taskId === taskId);
  if (!task || !active(task) || task.lease?.workerId !== worker ||
      task.lease?.token !== leaseToken || task.lease.expiresAt <= now) {
    throw new Error("A current, unexpired task lease is required for renewal.");
  }
  const renewals = Number.isInteger(task.lease.renewals) ? task.lease.renewals : 0;
  if (renewals >= MAX_LEASE_RENEWALS) {
    throw new Error("Task lease renewal limit reached; checkpoint or yield the task.");
  }
  task.lease.renewals = renewals + 1;
  task.lease.expiresAt = now + leaseMs;
  event(task, "lease_renewed", now, worker, "Task lease renewed (" + task.lease.renewals + "/" + MAX_LEASE_RENEWALS + ").");
  next.revision += 1;
  next.updatedAt = new Date(now).toISOString();
  next.events.push({
    type: "task_lease_renewed",
    at: new Date(now).toISOString(),
    actor: worker,
    detail: taskId + ":" + task.lease.renewals
  });
  return next;
}

export function checkpointSprintTask(snapshot, { taskId, workerId, leaseToken, checkpoint, now = Date.now() }) {
  assertSprint(snapshot);
  const next = clone(snapshot);
  const task = next.tasks.find(item => item.taskId === taskId);
  if (!task || !active(task) || task.lease?.workerId !== workerId || task.lease?.token !== leaseToken || task.lease.expiresAt <= now) {
    throw new Error("A current, unexpired task lease is required to checkpoint work.");
  }
  if (!checkpoint || typeof checkpoint !== "object" || Array.isArray(checkpoint)) throw new Error("Checkpoint must be a structured object.");
  const serialized = JSON.stringify(checkpoint);
  if (Buffer.byteLength(serialized, "utf8") > 64_000) throw new Error("Checkpoint exceeds 64 KB.");
  const sourceHash = hash(checkpoint);
  task.checkpoint = { data: clone(checkpoint), sourceHash, recordedAt: now, recordedBy: workerId };
  task.status = "checkpointed";
  task.lease = null;
  event(task, "checkpointed", now, workerId, "Checkpoint persisted with SHA-256 integrity hash.");
  next.revision += 1;
  next.updatedAt = new Date(now).toISOString();
  next.events.push({ type: "checkpoint_saved", at: new Date(now).toISOString(), actor: workerId, detail: "Checkpoint saved for " + taskId + "." });
  return next;
}

export function verifySprintCheckpoint(task) {
  if (!task?.checkpoint || typeof task.checkpoint !== "object") return false;
  return typeof task.checkpoint.sourceHash === "string" && task.checkpoint.sourceHash === hash(task.checkpoint.data);
}

function applySprintTaskTransition(snapshot, { taskId, workerId, leaseToken, to, message, evidence = null, guardianReceipt = null, now = Date.now() }) {
  assertSprint(snapshot);
  if (!["running", "completed", "blocked", "failed"].includes(to)) throw new Error("Unsupported sprint task transition.");
  const next = clone(snapshot);
  const task = next.tasks.find(item => item.taskId === taskId);
  if (!task || !active(task) || task.lease?.workerId !== workerId || task.lease?.token !== leaseToken || task.lease.expiresAt <= now) {
    throw new Error("A current, unexpired task lease is required for this transition.");
  }
  if (to === "completed") {
    if (!evidence || typeof evidence !== "object" || !Array.isArray(evidence.tests) || evidence.tests.length === 0) {
      throw new Error("Task completion requires test evidence; this is not GUARDIAN approval.");
    }
    if (!guardianReceipt || guardianReceipt.schemaVersion !== 1 || guardianReceipt.sprintId !== next.sprintId ||
        guardianReceipt.taskId !== task.taskId || guardianReceipt.track !== task.track ||
        !HASH.test(guardianReceipt.auditRecordHash || "")) {
      throw new Error("Task completion requires its verified, task-bound GUARDIAN receipt.");
    }
    task.guardianReceipt = clone(guardianReceipt);
  }
  task.status = to;
  if (to !== "running") task.lease = null;
  if (evidence !== null) task.testEvidence.push(clone(evidence));
  event(task, to, now, workerId, required(message, "Transition message", 1000));
  next.revision += 1;
  next.updatedAt = new Date(now).toISOString();
  next.events.push({ type: "task_" + to, at: new Date(now).toISOString(), actor: workerId, detail: taskId });
  return next;
}


export function transitionSprintTask(snapshot, args) {
  if (args?.to === "completed") {
    throw new Error("DMP tasks can complete only through completeSprintTask after independent GUARDIAN verification.");
  }
  return applySprintTaskTransition(snapshot, args);
}

export async function completeSprintTask(snapshot, args) {
  assertSprint(snapshot);
  const task = snapshot.tasks.find(item => item.taskId === args?.taskId);
  if (!task) throw new Error("DMP task was not found in this sprint.");
  await verifyDmpGuardianReceipt(args.guardianReceipt, { task, evidence: args.evidence, auditStore: args.auditStore });
  return applySprintTaskTransition(snapshot, {
    ...args,
    guardianReceipt: args.guardianReceipt,
    to: "completed",
    message: args.message ?? "GUARDIAN verified test evidence and the task is complete."
  });
}

export function createCapabilityRegistry(entries, { revision = 1, updatedAt = new Date().toISOString() } = {}) {
  if (!Array.isArray(entries) || entries.length > 100) throw new Error("Capability registry entries must be a bounded array.");
  const seen = new Set();
  const agents = entries.map(entry => {
    const role = required(entry.role, "Agent role", 80);
    if (seen.has(role)) throw new Error("Agent roles must be unique.");
    seen.add(role);
    const implemented = entry.implemented === true;
    const runnable = implemented && entry.runnable === true;
    return { role, implemented, runnable, entrypoint: entry.entrypoint ?? null, capabilities: uniqueStrings(entry.capabilities ?? [], "Agent capabilities"), status: runnable ? "runnable" : implemented ? "implemented_not_runnable" : "documented_only" };
  });
  return { schemaVersion: 1, revision, updatedAt, agents };
}

export function selectNextAgentImprovement(registry, { cursor = 0, excludedRoles = [] } = {}) {
  if (!registry || registry.schemaVersion !== 1 || !Array.isArray(registry.agents)) throw new Error("A valid capability registry is required.");
  const excluded = new Set(uniqueStrings(excludedRoles, "Excluded roles", 100));
  const runnable = registry.agents.filter(agent => agent.runnable && agent.implemented && !excluded.has(agent.role));
  if (!runnable.length) return { selected: null, nextCursor: 0, skipped: registry.agents.filter(agent => !agent.runnable).map(agent => ({ role: agent.role, reason: agent.status })) };
  const index = ((Number.isInteger(cursor) ? cursor : 0) % runnable.length + runnable.length) % runnable.length;
  return { selected: clone(runnable[index]), nextCursor: (index + 1) % runnable.length, skipped: registry.agents.filter(agent => !agent.runnable).map(agent => ({ role: agent.role, reason: agent.status })) };
}


export function createAgentImprovementMission({
  registry, missionId, taskId, objective, cursor = 0, excludedRoles = [],
  kind = "manual", payload = {}, tasks = null
} = {}) {
  const selection = selectNextAgentImprovement(registry, { cursor, excludedRoles });
  if (!selection.selected) {
    throw new Error("No implemented and runnable ASTRION agent is available for Mission B; documented-only roles were skipped.");
  }
  const requestedTasks = tasks ?? [{ taskId, objective, kind, payload }];
  if (!Array.isArray(requestedTasks) || requestedTasks.length < 1 || requestedTasks.length > 16) {
    throw new Error("Mission B requires one to sixteen bounded workstream tasks.");
  }
  const normalizedTasks = requestedTasks.map((task, index) => ({
    taskId: required(task.taskId, "Agent-improvement task ID " + index, 64),
    objective: required(task.objective, "Agent-improvement objective " + index),
    agentRole: selection.selected.role,
    kind: task.kind ?? "manual",
    payload: task.payload ?? {},
    dependencies: uniqueStrings(task.dependencies ?? [], "Mission-B task dependencies"),
    resourceClaims: uniqueStrings(task.resourceClaims ?? task.payload?.paths ?? [], "Mission-B resource claims")
  }));
  if (new Set(normalizedTasks.map(task => task.taskId)).size !== normalizedTasks.length) {
    throw new Error("Mission-B workstream task IDs must be unique.");
  }
  return {
    missionId: required(missionId, "Agent-improvement mission ID", 64),
    rotationCursor: selection.nextCursor,
    selectedRole: selection.selected.role,
    skippedRoles: selection.skipped,
    registryRevision: registry.revision ?? null,
    tasks: normalizedTasks
  };
}

export function createDmpSprintFromFounderTask({
  sprintId, ownerId, founderMission, registry,
  agentImprovementMissionId, agentImprovementTaskId, agentImprovementObjective,
  cursor = 0, excludedRoles = [], agentImprovementKind = "manual",
  agentImprovementPayload = {}, agentImprovementTasks = null, maxConcurrency = 2, primaryReservedSlots = 1,
  createdAt = new Date().toISOString()
} = {}) {
  const mission = createAgentImprovementMission({
    registry,
    missionId: agentImprovementMissionId,
    taskId: agentImprovementTaskId,
    objective: agentImprovementObjective,
    cursor,
    excludedRoles,
    kind: agentImprovementKind,
    payload: agentImprovementPayload,
    tasks: agentImprovementTasks
  });
  const sprint = createDualMissionSprint({
    sprintId, ownerId, founderMission,
    agentImprovementMission: mission,
    maxConcurrency, primaryReservedSlots, createdAt
  });
  return Object.freeze({
    sprint,
    selectedAgentRole: mission.selectedRole,
    skippedAgentRoles: mission.skippedRoles,
    nextRotationCursor: mission.rotationCursor
  });
}

export async function verifyPersistedSprintCompletionReceipts(snapshot, auditStore) {
  assertSprint(snapshot);
  const completed = snapshot.tasks.filter(task => task.status === "completed");
  if (completed.length === 0) return { valid: true, count: 0 };
  if (!auditStore) throw new Error("GUARDIAN audit storage is required to revalidate persisted completion receipts.");
  for (const task of completed) {
    const evidence = task.testEvidence?.at(-1);
    await verifyDmpGuardianReceipt(task.guardianReceipt, { task, evidence, auditStore });
  }
  return { valid: true, count: completed.length };
}

export function verifySprintSnapshot(snapshot) {
  assertSprint(snapshot);
  for (const task of snapshot.tasks) if (task.checkpoint && !verifySprintCheckpoint(task)) throw new Error("Sprint checkpoint integrity check failed for " + task.taskId + ".");
  return true;
}

export const DMP_RUNTIME_POLICY = Object.freeze({
  schemaVersion: 1,
  maxTasks: MAX_TASKS,
  maxConcurrency: MAX_CLAIMS,
  maxLeaseMs: 15 * 60_000,
  maxAttempts: 5,
  checkpointMaxBytes: 64_000,
  primaryReservedSlots: 1,
  protectedTransitionsRequireSeparateGuardianVerification: true,
  requiresGuardianReceiptForTaskCompletion: true,
  persistsGuardianReceiptWithCompletedTask: true,
  revalidatesPersistedGuardianReceiptsBeforeRecovery: true,
  persistenceRequiredForOperationalStatus: true,
  mayCommit: false,
  mayPush: false,
  mayMerge: false,
  mayDeploy: false
});
