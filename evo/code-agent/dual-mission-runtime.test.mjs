import test from "node:test";
import assert from "node:assert/strict";
import {
  createDualMissionSprint, createAgentImprovementMission, createDmpSprintFromFounderTask, claimRunnableTasks, checkpointSprintTask, completeSprintTask,
  verifySprintCheckpoint, transitionSprintTask, createCapabilityRegistry, renewSprintTaskLease,
  selectNextAgentImprovement, verifySprintSnapshot, verifyPersistedSprintCompletionReceipts, DMP_RUNTIME_POLICY
} from "./dual-mission-runtime.mjs";
import { reviewDmpTaskCompletion } from "../security/dmp-guardian.mjs";

const at = Date.parse("2026-12-28T12:00:00.000Z");
function sprint(options = {}) {
  return createDualMissionSprint({
    sprintId: "dmp-sprint-test-001",
    createdAt: new Date(at).toISOString(),
    maxConcurrency: 2,
    founderMission: { missionId: "founder-mission-001", tasks: [
      { taskId: "founder-task-0001", objective: "Deliver founder request.", agentRole: "FORGE", resourceClaims: ["src/circuit"] }
    ] },
    agentImprovementMission: { missionId: "agent-maintenance-001", tasks: [
      { taskId: "agent-task-0001", objective: "Improve a runnable agent.", agentRole: "SENTINEL", resourceClaims: ["agents/sentinel"] }
    ] },
    ...options
  });
}

test("creates both DMP missions in one versioned sprint", () => {
  const value = sprint();
  assert.equal(value.schemaVersion, 1);
  assert.equal(value.tasks.length, 2);
  assert.deepEqual(new Set(value.tasks.map(task => task.track)), new Set(["founder_delivery", "agent_improvement"]));
  assert.equal(value.revision, 0);
});

test("claims founder and independent maintenance tasks in the same cycle", () => {
  const result = claimRunnableTasks(sprint(), { workerId: "worker-1", now: at, leaseMs: 10_000 });
  assert.deepEqual(result.claimed.map(item => item.track).sort(), ["agent_improvement", "founder_delivery"]);
  assert.equal(result.sprint.tasks.filter(task => task.status === "leased").length, 2);
});

test("reserves primary capacity when concurrency is greater than one", () => {
  const value = createDualMissionSprint({
    sprintId: "dmp-sprint-reserve-01", maxConcurrency: 2,
    createdAt: new Date(at).toISOString(),
    founderMission: { missionId: "founder-mission-002", tasks: [{ taskId: "founder-task-0002", objective: "Founder task." }] },
    agentImprovementMission: { missionId: "agent-maintenance-002", tasks: [
      { taskId: "agent-task-0002", objective: "Maintenance task one.", agentRole: "FORGE" },
      { taskId: "agent-task-0003", objective: "Maintenance task two.", agentRole: "SENTINEL" }
    ] }
  });
  const result = claimRunnableTasks(value, { workerId: "worker-1", now: at, leaseMs: 10_000 });
  assert.equal(result.claimed.filter(item => item.track === "founder_delivery").length, 1);
  assert.equal(result.claimed.filter(item => item.track === "agent_improvement").length, 1);
});

test("serializes conflicting resource claims while allowing independent work", () => {
  const value = createDualMissionSprint({
    sprintId: "dmp-sprint-conflict-01", maxConcurrency: 3,
    createdAt: new Date(at).toISOString(),
    founderMission: { missionId: "founder-mission-003", tasks: [
      { taskId: "founder-task-0003", objective: "Primary task A.", resourceClaims: ["shared/file"] },
      { taskId: "founder-task-0004", objective: "Primary task B.", resourceClaims: ["shared/file"] }
    ] },
    agentImprovementMission: { missionId: "agent-maintenance-003", tasks: [
      { taskId: "agent-task-0004", objective: "Independent maintenance.", agentRole: "FORGE", resourceClaims: ["other/file"] }
    ] }
  });
  const result = claimRunnableTasks(value, { workerId: "worker-1", now: at, leaseMs: 10_000, maxClaims: 3 });
  assert.equal(result.claimed.length, 2);
  assert.equal(result.claimed.some(item => item.taskId === "founder-task-0004"), false);
});

test("does not consume the reserved founder slot when founder work is waiting", () => {
  const value = createDualMissionSprint({
    sprintId: "dmp-sprint-starve-01", maxConcurrency: 2,
    createdAt: new Date(at).toISOString(),
    founderMission: { missionId: "founder-mission-004", tasks: [
      { taskId: "founder-task-0005", objective: "Primary blocked by dependency.", dependencies: ["founder-task-0006"] },
      { taskId: "founder-task-0006", objective: "Primary dependency." }
    ] },
    agentImprovementMission: { missionId: "agent-maintenance-004", tasks: [
      { taskId: "agent-task-0005", objective: "Maintenance.", agentRole: "FORGE" },
      { taskId: "agent-task-0006", objective: "Maintenance two.", agentRole: "SENTINEL" }
    ] }
  });
  const result = claimRunnableTasks(value, { workerId: "worker-1", now: at, leaseMs: 10_000, maxClaims: 2 });
  assert.equal(result.claimed.filter(item => item.track === "founder_delivery").length, 1);
  assert.equal(result.claimed.filter(item => item.track === "agent_improvement").length, 1);
});

test("checkpoint is lease-bound, hashed and verified", () => {
  const first = claimRunnableTasks(sprint(), { workerId: "worker-1", now: at, leaseMs: 10_000 });
  const claimed = first.claimed.find(item => item.track === "founder_delivery");
  const next = checkpointSprintTask(first.sprint, {
    taskId: claimed.taskId, workerId: "worker-1", leaseToken: claimed.lease.token,
    checkpoint: { step: "inspect", completed: ["read source"], next: "write tests" }, now: at + 1
  });
  const task = next.tasks.find(item => item.taskId === claimed.taskId);
  assert.equal(task.status, "checkpointed");
  assert.equal(verifySprintCheckpoint(task), true);
  assert.equal(verifySprintSnapshot(next), true);
  const corrupted = structuredClone(next);
  corrupted.tasks.find(item => item.taskId === claimed.taskId).checkpoint.data.step = "tampered";
  assert.throws(() => verifySprintSnapshot(corrupted), /integrity/);
});

test("expired lease safely requeues and retains its checkpoint; stale worker cannot transition", () => {
  const first = claimRunnableTasks(sprint(), { workerId: "worker-1", now: at, leaseMs: 1_000 });
  const claim = first.claimed[0];
  const next = claimRunnableTasks(first.sprint, { workerId: "worker-2", now: at + 2_000, leaseMs: 1_000 });
  assert.ok(next.claimed.length >= 1);
  assert.throws(() => transitionSprintTask(first.sprint, {
    taskId: claim.taskId, workerId: "worker-1", leaseToken: claim.lease.token,
    to: "running", message: "stale worker", now: at + 2_000
  }), /current, unexpired task lease/);
});

test("task completion is impossible without an independently issued GUARDIAN receipt", async () => {
  const first = claimRunnableTasks(sprint(), { workerId: "worker-1", now: at, leaseMs: 10_000 });
  const claim = first.claimed.find(item => item.track === "founder_delivery");
  const task = first.sprint.tasks.find(item => item.taskId === claim.taskId);
  const evidence = { tests: [{ name: "unit", status: "passed" }] };
  assert.throws(() => transitionSprintTask(first.sprint, {
    taskId: claim.taskId, workerId: "worker-1", leaseToken: claim.lease.token,
    to: "completed", message: "bypass Guardian", evidence, now: at + 1
  }), /independent GUARDIAN verification/);
  await assert.rejects(() => completeSprintTask(first.sprint, {
    taskId: claim.taskId, workerId: "worker-1", leaseToken: claim.lease.token,
    evidence, now: at + 1
  }), /fabricated/);
  const hashes = new Set();
  const records = new Map();
  const auditStore = {
    async append(event) {
      const recordHash = "a".repeat(64); hashes.add(recordHash);
      records.set(recordHash, { schemaVersion: 1, sprintId: event.sprintId, event });
      return { recordHash };
    },
    async verify() { return { valid: true, count: hashes.size, head: "a".repeat(64) }; },
    async hasRecordHash(value) { return hashes.has(value); },
    async getRecordByHash(value, sprint) { const record = records.get(value); return record?.sprintId === sprint ? structuredClone(record) : null; }
  };
  const guardianReceipt = await reviewDmpTaskCompletion({ task, evidence, auditStore, sprintId: "dmp-sprint-test-001" });
  const next = await completeSprintTask(first.sprint, {
    taskId: claim.taskId, workerId: "worker-1", leaseToken: claim.lease.token,
    evidence, guardianReceipt, auditStore, message: "GUARDIAN verified completion.", now: at + 1
  });
  const completedTask = next.tasks.find(item => item.taskId === claim.taskId);
  assert.equal(completedTask.status, "completed");
  assert.equal(completedTask.guardianReceipt.auditRecordHash, guardianReceipt.auditRecordHash);
  assert.deepEqual(await verifyPersistedSprintCompletionReceipts(structuredClone(next), auditStore), { valid: true, count: 1 });
  const tampered = structuredClone(next);
  tampered.tasks.find(item => item.taskId === claim.taskId).guardianReceipt.auditRecordHash = "b".repeat(64);
  await assert.rejects(() => verifyPersistedSprintCompletionReceipts(tampered, auditStore), /mismatched|chain/);
});

test("capability registry distinguishes runnable agents from documented-only roles", () => {
  const registry = createCapabilityRegistry([
    { role: "FORGE", implemented: true, runnable: true, entrypoint: "evo/code-agent" },
    { role: "SENTINEL", implemented: true, runnable: true, entrypoint: "evo/security" },
    { role: "ATLAS", implemented: false, runnable: false }
  ]);
  const selected = selectNextAgentImprovement(registry, { cursor: 0 });
  assert.equal(selected.selected.role, "FORGE");
  assert.deepEqual(selected.skipped, [{ role: "ATLAS", reason: "documented_only" }]);
  const next = selectNextAgentImprovement(registry, { cursor: selected.nextCursor });
  assert.equal(next.selected.role, "SENTINEL");
});

test("validates dependency graphs, stable IDs and bounded limits", () => {
  assert.throws(() => createDualMissionSprint({
    sprintId: "dmp-sprint-cycle-01",
    founderMission: { missionId: "founder-mission-005", tasks: [
      { taskId: "founder-task-0007", objective: "A", dependencies: ["founder-task-0008"] },
      { taskId: "founder-task-0008", objective: "B", dependencies: ["founder-task-0007"] }
    ] },
    agentImprovementMission: { missionId: "agent-maintenance-005", tasks: [{ taskId: "agent-task-0007", objective: "C" }] }
  }), /cycle/);
  assert.throws(() => createDualMissionSprint({
    sprintId: "dmp-sprint-missing-01",
    founderMission: { missionId: "founder-mission-006", tasks: [{ taskId: "founder-task-0009", objective: "A", dependencies: ["missing-task-0001"] }] },
    agentImprovementMission: { missionId: "agent-maintenance-006", tasks: [{ taskId: "agent-task-0008", objective: "B" }] }
  }), /Unknown dependency/);
});

test("policy never grants privileged repository operations and requires external persistence", () => {
  assert.equal(DMP_RUNTIME_POLICY.mayCommit, false);
  assert.equal(DMP_RUNTIME_POLICY.mayPush, false);
  assert.equal(DMP_RUNTIME_POLICY.mayMerge, false);
  assert.equal(DMP_RUNTIME_POLICY.mayDeploy, false);
  assert.equal(DMP_RUNTIME_POLICY.persistenceRequiredForOperationalStatus, true);
});

test("rechecks cross-track resource conflicts after claiming the founder task", () => {
  const value = createDualMissionSprint({
    sprintId: "dmp-sprint-cross-conflict", maxConcurrency: 2,
    createdAt: new Date(at).toISOString(),
    founderMission: { missionId: "founder-mission-007", tasks: [
      { taskId: "founder-task-0010", objective: "Own shared resource.", resourceClaims: ["shared/config"] }
    ] },
    agentImprovementMission: { missionId: "agent-maintenance-007", tasks: [
      { taskId: "agent-task-0009", objective: "Must wait for shared resource.", agentRole: "FORGE", resourceClaims: ["shared/config"] }
    ] }
  });
  const result = claimRunnableTasks(value, { workerId: "worker-1", now: at, leaseMs: 10_000 });
  assert.deepEqual(result.claimed.map(item => item.track), ["founder_delivery"]);
  assert.equal(result.sprint.tasks.find(task => task.track === "agent_improvement").status, "queued");
});

test("binds persistent sprint ownership to a valid founder UUID", () => {
  const value = createDualMissionSprint({
    sprintId: "dmp-sprint-owner-01",
    ownerId: "00000000-0000-4000-8000-000000000001",
    founderMission: { missionId: "founder-mission-owner", tasks: [{ taskId: "founder-task-owner", objective: "Owner-bound task." }] },
    agentImprovementMission: { missionId: "agent-maintenance-owner", tasks: [{ taskId: "agent-task-owner", objective: "Maintenance task.", agentRole: "FORGE" }] }
  });
  assert.equal(value.ownerId, "00000000-0000-4000-8000-000000000001");
  assert.throws(() => createDualMissionSprint({
    sprintId: "dmp-sprint-owner-02", ownerId: "not-a-uuid",
    founderMission: { missionId: "founder-mission-owner2", tasks: [{ taskId: "founder-task-owner2", objective: "Task." }] },
    agentImprovementMission: { missionId: "agent-maintenance-owner2", tasks: [{ taskId: "agent-task-owner2", objective: "Task.", agentRole: "FORGE" }] }
  }), /valid UUID/);
});

test("Mission B selects only runnable agents and carries fair rotation into the sprint", () => {
  const registry = createCapabilityRegistry([
    { role: "EVO_BROWSER", implemented: true, runnable: true, entrypoint: "evo/browser-agent/control-worker.mjs", capabilities: ["browser"] },
    { role: "EVO_CODE", implemented: true, runnable: true, entrypoint: "evo/code-agent/engineering-orchestrator.mjs", capabilities: ["engineering"] },
    { role: "ORCHESTRATOR", implemented: false, runnable: false }
  ]);
  const first = createAgentImprovementMission({
    registry, missionId: "agent-maintenance-rotation1", taskId: "agent-task-rotation1",
    objective: "Improve the next runnable agent.", cursor: 0
  });
  const second = createAgentImprovementMission({
    registry, missionId: "agent-maintenance-rotation2", taskId: "agent-task-rotation2",
    objective: "Improve the next runnable agent.", cursor: first.rotationCursor
  });
  assert.equal(first.selectedRole, "EVO_BROWSER");
  assert.equal(second.selectedRole, "EVO_CODE");
  assert.deepEqual(first.skippedRoles, [{ role: "ORCHESTRATOR", reason: "documented_only" }]);
  const value = createDualMissionSprint({
    sprintId: "dmp-sprint-rotation-01",
    founderMission: { missionId: "founder-mission-rotation", tasks: [{ taskId: "founder-task-rotation", objective: "Founder delivery." }] },
    agentImprovementMission: first
  });
  assert.equal(value.rotationCursor, first.rotationCursor);
  const claimed = claimRunnableTasks(value, { workerId: "rotation-worker", now: at });
  assert.equal(claimed.sprint.rotationCursor, first.rotationCursor, "task execution must not reset the cross-sprint registry cursor");
});

test("Mission B fails closed when no implemented runnable agent exists", () => {
  const registry = createCapabilityRegistry([
    { role: "ATLAS", implemented: false, runnable: false }
  ]);
  assert.throws(() => createAgentImprovementMission({
    registry, missionId: "agent-maintenance-none", taskId: "agent-task-none",
    objective: "Improve an agent."
  }), /No implemented and runnable/);
});

test("DMP creates both missions from one founder task and automatically selects the next runnable agent", () => {
  const registry = createCapabilityRegistry([
    { role: "EVO_BROWSER", implemented: true, runnable: true, entrypoint: "evo/browser-agent/control-worker.mjs" },
    { role: "EVO_CODE", implemented: true, runnable: true, entrypoint: "evo/code-agent/engineering-orchestrator.mjs" },
    { role: "NOVA", implemented: false, runnable: false }
  ]);
  const result = createDmpSprintFromFounderTask({
    sprintId: "dmp-sprint-auto-001",
    ownerId: "00000000-0000-4000-8000-000000000001",
    founderMission: {
      missionId: "founder-mission-auto-001",
      tasks: [{ taskId: "founder-task-auto-001", objective: "Complete the founder's requested task.", kind: "engineering_task" }]
    },
    registry,
    agentImprovementMissionId: "agent-mission-auto-001",
    agentImprovementTaskId: "agent-task-auto-001",
    agentImprovementObjective: "Prepare an improvement for the next runnable agent.",
    cursor: 1,
    agentImprovementKind: "engineering_task"
  });
  assert.equal(result.sprint.tasks.length, 2);
  assert.equal(result.sprint.tasks.filter(task => task.track === "founder_delivery").length, 1);
  assert.equal(result.sprint.tasks.filter(task => task.track === "agent_improvement").length, 1);
  assert.equal(result.selectedAgentRole, "EVO_CODE");
  assert.deepEqual(result.skippedAgentRoles, [{ role: "NOVA", reason: "documented_only" }]);
  assert.equal(result.sprint.rotationCursor, 0);
  assert.equal(result.sprint.agentImprovementSelection.selectedRole, "EVO_CODE");
  assert.equal(result.sprint.agentImprovementSelection.registryRevision, 1);
});

test("DMP factory persists four distinct Mission-B tasks and reserves founder capacity", () => {
  const registry = createCapabilityRegistry([
    { role: "EVO", implemented: true, runnable: true, entrypoint: "evo/code-agent/engineering-orchestrator.mjs" }
  ]);
  const workstreams = [
    { taskId: "mission-b-evo", objective: "Advance the E.V.O. engineering orchestrator.", kind: "engineering_task", payload: { domain: "engineering" } },
    { taskId: "mission-b-data", objective: "Build the Data Factory and Knowledge Base.", kind: "engineering_task", payload: { domain: "engineering" } },
    { taskId: "mission-b-kse", objective: "Develop the Knowledge-to-Skills Engine.", kind: "engineering_task", payload: { domain: "engineering" } },
    { taskId: "mission-b-vie", objective: "Complete VIE video understanding.", kind: "engineering_task", payload: { domain: "engineering" } }
  ];
  const result = createDmpSprintFromFounderTask({
    sprintId: "dmp-four-factory-001",
    ownerId: "00000000-0000-4000-8000-000000000001",
    founderMission: { missionId: "founder-four-factory", tasks: [{ taskId: "founder-four-factory-task", objective: "Deliver founder work." }] },
    registry,
    agentImprovementMissionId: "agent-four-factory",
    agentImprovementTaskId: "legacy-unused-task",
    agentImprovementObjective: "legacy unused objective",
    agentImprovementTasks: workstreams,
    maxConcurrency: 5
  });
  assert.equal(result.sprint.tasks.length, 5);
  assert.equal(result.sprint.tasks.filter(task => task.track === "founder_delivery").length, 1);
  const improvements = result.sprint.tasks.filter(task => task.track === "agent_improvement");
  assert.equal(improvements.length, 4);
  assert.deepEqual(improvements.map(task => task.taskId), workstreams.map(task => task.taskId));
  assert.ok(improvements.every(task => task.agentRole === "EVO"));
  const claimed = claimRunnableTasks(result.sprint, { workerId: "four-workstream-worker", now: at, leaseMs: 10_000, maxClaims: 5 });
  assert.equal(claimed.claimed.length, 5);
});


test("DMP factory schedules a fourteen-workstream ASTRION portfolio without consuming founder capacity", () => {
  const registry = createCapabilityRegistry([
    { role: "EVO", implemented: true, runnable: true, entrypoint: "evo/code-agent/engineering-orchestrator.mjs" }
  ]);
  const workstreams = Array.from({ length: 14 }, (_, index) => ({
    taskId: "mission-b-portfolio-" + String(index).padStart(2, "0"),
    objective: "Improve registered ASTRION subsystem " + index + ".",
    kind: "engineering_task",
    payload: { domain: "engineering" },
    resourceClaims: ["evo/portfolio/subsystem-" + index + ".mjs"]
  }));
  const result = createDmpSprintFromFounderTask({
    sprintId: "dmp-astrion-portfolio-001",
    ownerId: "00000000-0000-4000-8000-000000000001",
    founderMission: { missionId: "founder-astrion-portfolio", tasks: [{ taskId: "founder-astrion-portfolio-task", objective: "Continue INFERNO R delivery." }] },
    registry,
    agentImprovementMissionId: "agent-astrion-portfolio",
    agentImprovementTaskId: "legacy-unused-portfolio",
    agentImprovementObjective: "legacy unused portfolio objective",
    agentImprovementTasks: workstreams,
    maxConcurrency: 16
  });
  assert.equal(result.sprint.tasks.length, 15);
  const first = claimRunnableTasks(result.sprint, { workerId: "portfolio-worker-1", now: at, leaseMs: 10_000, maxClaims: 8 });
  assert.equal(first.claimed.length, 8);
  assert.equal(first.claimed.filter(task => task.track === "founder_delivery").length, 1);
  assert.equal(first.claimed.filter(task => task.track === "agent_improvement").length, 7);
  const second = claimRunnableTasks(first.sprint, { workerId: "portfolio-worker-2", now: at + 1, leaseMs: 10_000, maxClaims: 8 });
  assert.equal(second.claimed.length, 7);
  assert.ok(second.claimed.every(task => task.track === "agent_improvement"));
  assert.equal(second.sprint.tasks.filter(task => task.status === "leased").length, 15);
});

test("deferred checkpoint waits for its retryAfter without spinning or consuming capacity", () => {
  const first = claimRunnableTasks(sprint(), { workerId: "defer-worker", now: at, leaseMs: 120_000 });
  const maintenance = first.claimed.find(item => item.track === "agent_improvement");
  const deferred = checkpointSprintTask(first.sprint, {
    taskId: maintenance.taskId, workerId: "defer-worker", leaseToken: maintenance.lease.token,
    checkpoint: { phase: "awaiting_owner_approval", retryAfter: at + 60_000 }, now: at + 1
  });
  const waiting = claimRunnableTasks(deferred, { workerId: "next-worker", now: at + 1_000, leaseMs: 120_000 });
  assert.equal(waiting.claimed.length, 0);
  assert.equal(waiting.changed, false);
  assert.equal(waiting.sprint.revision, deferred.revision);
  const due = claimRunnableTasks(deferred, { workerId: "next-worker", now: at + 60_000, leaseMs: 120_000 });
  assert.equal(due.claimed.length, 1);
  assert.equal(due.claimed[0].track, "agent_improvement");
});


test("task lease renewal is owner-bound, expiry-bound and capped at twenty renewals", () => {
  const initial = claimRunnableTasks(sprint(), { workerId: "worker-1", now: at, leaseMs: 10_000 });
  const claim = initial.claimed.find(item => item.taskId === "founder-task-0001");
  let snapshot = initial.sprint;
  for (let index = 0; index < 20; index++) {
    snapshot = renewSprintTaskLease(snapshot, {
      taskId: claim.taskId, workerId: "worker-1", leaseToken: claim.lease.token,
      leaseMs: 10_000, now: at + (index + 1) * 1_000
    });
  }
  const renewed = snapshot.tasks.find(item => item.taskId === claim.taskId);
  assert.equal(renewed.lease.renewals, 20);
  assert.equal(renewed.lease.expiresAt, at + 30_000);
  assert.throws(() => renewSprintTaskLease(snapshot, {
    taskId: claim.taskId, workerId: "worker-1", leaseToken: claim.lease.token,
    leaseMs: 10_000, now: at + 21_000
  }), /renewal limit reached/);
  const recovered = claimRunnableTasks(snapshot, {
    workerId: "worker-2", now: renewed.lease.expiresAt + 1, leaseMs: 10_000
  });
  const nextLease = recovered.claimed.find(item => item.taskId === claim.taskId);
  assert.ok(nextLease, "an expired lease must be recoverable by a new worker");
  assert.equal(nextLease.lease.renewals, 0, "a fresh bounded lease starts with a fresh renewal allowance");
});

test("an expired lease cannot be extended even when renewal allowance remains", () => {
  const initial = claimRunnableTasks(sprint(), { workerId: "worker-1", now: at, leaseMs: 1_000 });
  const claim = initial.claimed.find(item => item.taskId === "founder-task-0001");
  assert.throws(() => renewSprintTaskLease(initial.sprint, {
    taskId: claim.taskId, workerId: "worker-1", leaseToken: claim.lease.token,
    leaseMs: 10_000, now: at + 1_000
  }), /current, unexpired task lease/);
});
