import test from "node:test";
import assert from "node:assert/strict";
import { createDualMissionSprint } from "./dual-mission-runtime.mjs";
import { createAstrionRuntimeCapabilityRegistry } from "./astrion-agent-registry.mjs";
import { createDualMissionWorker, runActiveDmpSprints, selectFairActiveDmpSprintRows } from "./dual-mission-worker.mjs";
import { reviewDmpTaskCompletion } from "../security/dmp-guardian.mjs";

const testGuardianReviewer = request => reviewDmpTaskCompletion(request);
function createTestWorker(options) {
  return createDualMissionWorker({ guardianReviewer: testGuardianReviewer, ...options });
}

const owner = "00000000-0000-4000-8000-000000000001";
const now = 1_800_000_000_000;
const capabilityRegistry = createAstrionRuntimeCapabilityRegistry({ evoWorkerRunnable: true });
function fixture({ handlers = {}, guardian = true, clock = () => Date.now(), workstreamKey = null } = {}) {
  const snapshot = createDualMissionSprint({
    sprintId: "dmp-worker-sprint-001",
    ownerId: owner,
    maxConcurrency: 2,
    createdAt: new Date(now).toISOString(),
    founderMission: { missionId: "dmp-worker-founder-001", tasks: [
      { taskId: "dmp-worker-founder-task", kind: "founder_task", objective: "Deliver the founder request.", agentRole: "ORCHESTRATOR" }
    ] },
    agentImprovementMission: { missionId: "dmp-worker-agent-001", tasks: [
      { taskId: "dmp-worker-agent-task", kind: "agent_task", objective: "Improve an implemented agent.", agentRole: "EVO", ...(workstreamKey ? { payload: { workstreamKey } } : {}) }
    ] }
  });
  const row = { requested_by: owner, revision: 0, snapshot };
  const store = {
    async get(sprintId, ownerId) {
      if (sprintId !== snapshot.sprintId || ownerId !== owner) throw new Error("not found for this owner");
      return structuredClone(row);
    },
    async listActive(limit = 10) { return [structuredClone(row)].slice(0, limit); },
    async save(next, expectedRevision, ownerId) {
      if (ownerId !== owner) throw new Error("owner mismatch");
      if (row.revision !== expectedRevision) throw new Error("DMP sprint revision conflict");
      if (next.revision !== expectedRevision + 1) throw new Error("next exact revision required");
      row.snapshot = structuredClone(next);
      row.revision = next.revision;
      return structuredClone(row);
    }
  };
  const hashes = new Set();
  const records = new Map();
  let auditCount = 0;
  const guardianAuditStore = guardian ? {
    async append(event) {
      auditCount++;
      const recordHash = String(auditCount).padStart(64, "0");
      hashes.add(recordHash);
      records.set(recordHash, { schemaVersion: 1, sprintId: event.sprintId, event });
      return { recordHash };
    },
    async verify() { return { valid: true, count: auditCount, head: String(auditCount).padStart(64, "0") }; },
    async hasRecordHash(hash) { return hashes.has(hash); },
    async getRecordByHash(hash, sprint) { const record = records.get(hash); return record?.sprintId === sprint ? structuredClone(record) : null; }
  } : null;
  const worker = createTestWorker({
    store, workerId: "dmp-worker-01", ownerId: owner,
    capabilityRegistry,
    handlers: {
      founder_task: handlers.founder_task ?? (async () => ({ status: "completed", evidence: { tests: [{ name: "founder acceptance", status: "passed" }] } })),
      agent_task: handlers.agent_task ?? (async () => ({ status: "completed", evidence: { tests: [{ name: "agent evaluation", status: "passed" }] } }))
    },
    guardianAuditStore,
    maxClaims: 2,
    leaseMs: 30_000,
    clock
  });
  return { worker, store, row, guardianAuditStore };
}

test("one persistent worker cycle advances founder delivery and agent improvement in parallel", async () => {
  const { worker, store } = fixture();
  const result = await worker.runSprint("dmp-worker-sprint-001", { now });
  assert.equal(result.claimed, 2);
  assert.equal(result.completed, 2);
  assert.equal(result.throughput.taskCounts.completed, 2);
  assert.equal(result.throughput.guardianReceiptedOutputs, 2);
  assert.equal(result.throughput.workerInvocations, 1);
  assert.deepEqual(result.outcomes.map(item => item.outcome).sort(), ["completed_guardian_verified", "completed_guardian_verified"]);
  assert.ok(store);
  const final = await store.get("dmp-worker-sprint-001", owner);
  assert.ok(final.snapshot.tasks.every(task => task.status === "completed"));
});

test("missing GUARDIAN audit storage blocks completion without cancelling the other mission", async () => {
  const { worker, store } = fixture({ guardian: false });
  const result = await worker.runSprint("dmp-worker-sprint-001", { now });
  assert.equal(result.claimed, 2);
  assert.equal(result.completed, 0);
  const final = await store.get("dmp-worker-sprint-001", owner);
  assert.ok(final.snapshot.tasks.every(task => task.status === "blocked"));
});

test("unknown persisted workstream keys never fall back to a generic task handler", async () => {
  let genericHandlerCalled = false;
  const { worker, store } = fixture({
    workstreamKey: "unregistered-lane",
    handlers: {
      agent_task: async () => {
        genericHandlerCalled = true;
        return { status: "completed", evidence: { tests: [{ name: "generic fallback", status: "passed" }] } };
      }
    }
  });
  const result = await worker.runSprint("dmp-worker-sprint-001", { now });
  const final = await store.get("dmp-worker-sprint-001", owner);
  assert.equal(genericHandlerCalled, false);
  assert.equal(final.snapshot.tasks.find(task => task.track === "agent_improvement").status, "blocked");
  assert.equal(result.outcomes.find(item => item.track === "agent_improvement").outcome, "blocked_no_handler");
});

test("a failed agent-improvement handler does not cancel founder delivery", async () => {
  const { worker, store } = fixture({
    handlers: { agent_task: async () => { throw new Error("agent test harness unavailable"); } }
  });
  const result = await worker.runSprint("dmp-worker-sprint-001", { now });
  assert.equal(result.claimed, 2);
  assert.equal(result.completed, 1);
  const final = await store.get("dmp-worker-sprint-001", owner);
  assert.equal(final.snapshot.tasks.find(task => task.track === "founder_delivery").status, "completed");
  assert.equal(final.snapshot.tasks.find(task => task.track === "agent_improvement").status, "blocked");
});

test("worker refuses completion when no independent Guardian process is injected", () => {
  const { store, guardianAuditStore } = fixture();
  assert.throws(() => createDualMissionWorker({
    store, workerId: "dmp-no-guardian", ownerId: owner,
    capabilityRegistry, handlers: {}, guardianAuditStore
  }), /independent GUARDIAN review function/);
});

test("worker requires persistent storage, owner identity and an explicit handler registry", () => {
  assert.throws(() => createTestWorker({ workerId: "worker-1", ownerId: owner }), /persistent DMP sprint store/);
  assert.throws(() => createTestWorker({
    store: { get() {}, save() {} }, workerId: "worker-1", ownerId: "not-a-uuid", handlers: {}
  }), /owner must be a UUID/);
});

test("bounded recovery batch resumes owner-bound active sprints in oldest-first order", async () => {
  const { store } = fixture();
  const result = await runActiveDmpSprints({
    guardianReviewer: testGuardianReviewer,
    store, workerId: "dmp-recovery-worker", capabilityRegistry, handlers: {
      founder_task: async () => ({ status: "completed", evidence: { tests: [{ name: "founder", status: "passed" }] } }),
      agent_task: async () => ({ status: "completed", evidence: { tests: [{ name: "agent", status: "passed" }] } })
    },
    guardianAuditStore: {
      hashes: new Set(),
      records: new Map(),
      async append(event) {
        const recordHash = String(this.hashes.size + 1).padStart(64, "0");
        this.hashes.add(recordHash);
        this.records.set(recordHash, { schemaVersion: 1, sprintId: event.sprintId, event });
        return { recordHash };
      },
      async verify() { return { valid: true, count: this.hashes.size }; },
      async hasRecordHash(value) { return this.hashes.has(value); },
      async getRecordByHash(value, sprint) { const record = this.records.get(value); return record?.sprintId === sprint ? structuredClone(record) : null; }
    },
    maxSprintsPerCycle: 3,
    now
  });
  assert.equal(result.scanned, 1);
  assert.equal(result.processed, 1);
  assert.equal(result.outcomes[0].completed, 2);
});

test("recovery batch requires the persistent active-sprint index and bounded limits", async () => {
  await assert.rejects(() => runActiveDmpSprints({
    guardianReviewer: testGuardianReviewer, store: {}, workerId: "worker", handlers: {} }), /active-sprint listing/);
  await assert.rejects(() => runActiveDmpSprints({
    guardianReviewer: testGuardianReviewer, store: { listActive: async () => [] }, workerId: "worker", handlers: {}, maxSprintsPerCycle: 11 }), /between 1 and 10/);
});

test("persists expired-lease recovery even when the retry budget leaves no runnable tasks", async () => {
  const snapshot = createDualMissionSprint({
    sprintId: "dmp-worker-expiry-001",
    ownerId: owner,
    maxConcurrency: 2,
    createdAt: new Date(now).toISOString(),
    founderMission: { missionId: "dmp-expiry-founder-001", tasks: [
      { taskId: "dmp-expiry-founder-task", kind: "founder_task", objective: "Founder work.", maxAttempts: 1 }
    ] },
    agentImprovementMission: { missionId: "dmp-expiry-agent-001", tasks: [
      { taskId: "dmp-expiry-agent-task", kind: "agent_task", objective: "Agent improvement.", agentRole: "EVO", maxAttempts: 1 }
    ] }
  });
  const row = { requested_by: owner, revision: 0, snapshot };
  const store = {
    async get() { return structuredClone(row); },
    async save(next, expectedRevision) {
      if (row.revision !== expectedRevision) throw new Error("DMP sprint revision conflict");
      row.snapshot = structuredClone(next); row.revision = next.revision; return structuredClone(row);
    }
  };
  const worker = createTestWorker({
    store, workerId: "dmp-expiry-worker", ownerId: owner, capabilityRegistry, capabilityRegistry,
    handlers: {
      founder_task: async () => ({ status: "running", message: "Still working." }),
      agent_task: async () => ({ status: "running", message: "Still working." })
    },
    maxClaims: 2, leaseMs: 10_000
  });
  const first = await worker.runSprint(snapshot.sprintId, { now });
  assert.equal(first.claimed, 2);
  const recovered = await worker.runSprint(snapshot.sprintId, { now: now + 11_000 });
  assert.equal(recovered.claimed, 0);
  assert.equal(recovered.recoveredExpiredLeases, 2);
  assert.ok(row.snapshot.tasks.every(task => task.status === "blocked" && task.lease === null));
});

test("one owner's failed sprint does not starve later owners in the recovery batch", async () => {
  const secondOwner = "00000000-0000-4000-8000-000000000002";
  const second = createDualMissionSprint({
    sprintId: "dmp-worker-second-owner",
    ownerId: secondOwner,
    maxConcurrency: 2,
    founderMission: { missionId: "dmp-second-founder", tasks: [{ taskId: "dmp-second-founder-task", kind: "founder_task", objective: "Founder." }] },
    agentImprovementMission: { missionId: "dmp-second-agent", tasks: [{ taskId: "dmp-second-agent-task", kind: "agent_task", objective: "Maintenance.", agentRole: "EVO" }] }
  });
  const row = { requested_by: secondOwner, revision: 0, snapshot: second };
  const store = {
    async listActive() {
      return [
        { requested_by: owner, snapshot: { sprintId: "dmp-worker-sprint-001", ownerId: owner } },
        structuredClone(row)
      ];
    },
    async get(id, requestedOwner) {
      if (requestedOwner === owner) throw new Error("temporary storage outage");
      return structuredClone(row);
    },
    async save(next, expectedRevision) {
      if (row.revision !== expectedRevision) throw new Error("DMP sprint revision conflict");
      row.snapshot = structuredClone(next); row.revision = next.revision; return structuredClone(row);
    }
  };
  const hashes = new Set(); const records = new Map(); let count = 0;
  const auditStore = {
    async append(event) {
      const recordHash = String(++count).padStart(64, "0"); hashes.add(recordHash);
      records.set(recordHash, { schemaVersion: 1, sprintId: event.sprintId, event });
      return { recordHash };
    },
    async verify() { return { valid: true, count }; },
    async hasRecordHash(value) { return hashes.has(value); },
    async getRecordByHash(value, sprint) { const record = records.get(value); return record?.sprintId === sprint ? structuredClone(record) : null; }
  };
  const result = await runActiveDmpSprints({
    guardianReviewer: testGuardianReviewer,
    store, workerId: "dmp-batch-worker", capabilityRegistry,
    handlers: {
      founder_task: async () => ({ status: "completed", evidence: { tests: [{ name: "founder", status: "passed" }] } }),
      agent_task: async () => ({ status: "completed", evidence: { tests: [{ name: "agent", status: "passed" }] } })
    },
    guardianAuditStore: auditStore,
    maxSprintsPerCycle: 2,
    now
  });
  assert.equal(result.processed, 2);
  assert.equal(result.outcomes[0].status, "blocked");
  assert.equal(result.outcomes[1].completed, 2);
});

test("Mission B blocks documented-only agents while preserving founder delivery", async () => {
  const { store, row } = fixture();
  const documentedOnly = createAstrionRuntimeCapabilityRegistry({ evoWorkerRunnable: false });
  const worker = createTestWorker({
    store, workerId: "dmp-registry-worker", ownerId: owner,
    capabilityRegistry: documentedOnly,
    handlers: {
      founder_task: async () => ({ status: "completed", evidence: { tests: [{ name: "founder", status: "passed" }] } }),
      agent_task: async () => ({ status: "completed", evidence: { tests: [{ name: "agent", status: "passed" }] } })
    },
    guardianAuditStore: (() => {
      let recordedEvent = null;
      return {
        async append(value) { recordedEvent = structuredClone(value); return { recordHash: "b".repeat(64) }; },
        async verify() { return { valid: true, count: 1 }; },
        async hasRecordHash(value) { return value === "b".repeat(64); },
        async getRecordByHash(value, sprint) { return value === "b".repeat(64) && sprint === "dmp-worker-sprint-001" && recordedEvent ? { schemaVersion: 1, sprintId: sprint, event: structuredClone(recordedEvent) } : null; }
      };
    })()
  });
  const result = await worker.runSprint("dmp-worker-sprint-001", { now });
  assert.equal(result.completed, 1);
  assert.ok(result.outcomes.some(item => item.outcome === "blocked_agent_not_runnable"));
  assert.equal(row.snapshot.tasks.find(task => task.track === "founder_delivery").status, "completed");
  assert.equal(row.snapshot.tasks.find(task => task.track === "agent_improvement").status, "blocked");
});

test("worker refuses to run without a live capability registry", () => {
  const { store } = fixture();
  assert.throws(() => createTestWorker({
    store, workerId: "dmp-no-registry", ownerId: owner, handlers: {}
  }), /live DMP capability registry/);
});

test("an expired lease cannot be completed by a handler that outlives its lease; a new worker recovers it", async () => {
  let clockNow = now;
  const snapshot = createDualMissionSprint({
    sprintId: "dmp-worker-live-expiry",
    ownerId: owner,
    maxConcurrency: 2,
    createdAt: new Date(now).toISOString(),
    founderMission: { missionId: "dmp-live-founder", tasks: [
      { taskId: "dmp-live-founder-task", kind: "founder_task", objective: "Founder work.", maxAttempts: 3 }
    ] },
    agentImprovementMission: { missionId: "dmp-live-agent", tasks: [
      { taskId: "dmp-live-agent-task", kind: "agent_task", objective: "Improve E.V.O.", agentRole: "EVO", maxAttempts: 3 }
    ] }
  });
  const row = { requested_by: owner, revision: 0, snapshot };
  const store = {
    async get(id, requestedOwner) {
      if (id !== snapshot.sprintId || requestedOwner !== owner) throw new Error("not found for this owner");
      return structuredClone(row);
    },
    async listActive() { return [structuredClone(row)]; },
    async save(next, expectedRevision, requestedOwner) {
      if (requestedOwner !== owner || row.revision !== expectedRevision) throw new Error("DMP sprint revision conflict");
      row.snapshot = structuredClone(next); row.revision = next.revision; return structuredClone(row);
    }
  };
  let auditCount = 0;
  const auditHashes = new Set();
  const auditRecords = new Map();
  const audit = {
    async append(event) {
      auditCount++;
      const recordHash = String(auditCount).padStart(64, "0");
      auditHashes.add(recordHash);
      auditRecords.set(recordHash, { schemaVersion: 1, sprintId: event.sprintId, event });
      return { recordHash };
    },
    async verify() { return { valid: true, count: auditCount }; },
    async hasRecordHash(hash) { return auditHashes.has(hash); },
    async getRecordByHash(hash, sprint) { const record = auditRecords.get(hash); return record?.sprintId === sprint ? structuredClone(record) : null; }
  };
  const staleWorker = createTestWorker({
    store, workerId: "dmp-live-stale", ownerId: owner, capabilityRegistry,
    guardianAuditStore: audit, maxClaims: 2, leaseMs: 10_000, clock: () => clockNow,
    handlers: {
      founder_task: async () => { clockNow = now + 11_000; return { status: "completed", evidence: { tests: [{ name: "founder", status: "passed" }] } }; },
      agent_task: async () => { clockNow = now + 11_000; return { status: "completed", evidence: { tests: [{ name: "agent", status: "passed" }] } }; }
    }
  });
  const stale = await staleWorker.runSprint(snapshot.sprintId, { now });
  assert.equal(stale.completed, 0);
  assert.ok(stale.outcomes.every(item => item.outcome === "skipped_stale_lease"));
  assert.equal(auditCount, 0, "stale workers must not append completion-review receipts");
  assert.ok(row.snapshot.tasks.every(task => task.status === "leased"));

  const recoveredWorker = createTestWorker({
    store, workerId: "dmp-live-recovery", ownerId: owner, capabilityRegistry,
    guardianAuditStore: audit, maxClaims: 2, leaseMs: 10_000, clock: () => clockNow,
    handlers: {
      founder_task: async () => ({ status: "completed", evidence: { tests: [{ name: "founder", status: "passed" }] } }),
      agent_task: async () => ({ status: "completed", evidence: { tests: [{ name: "agent", status: "passed" }] } })
    }
  });
  const recovered = await recoveredWorker.runSprint(snapshot.sprintId, { now });
  assert.equal(recovered.completed, 2);
  assert.equal(auditCount, 2, "only the current lease owners should append completion-review receipts");
  assert.ok(row.snapshot.tasks.every(task => task.status === "completed"));
});

test("long-running handlers can renew both mission leases before the original expiry", async () => {
  let clockNow = now;
  let renewedCount = 0;
  let signalBothRenewed;
  const bothRenewed = new Promise(resolve => { signalBothRenewed = resolve; });
  const handler = async (_task, context) => {
    clockNow = now + 9_000;
    const renewed = await context.heartbeat();
    assert.equal(renewed.persisted, true);
    assert.equal(renewed.status, "leased");
    assert.equal(renewed.leaseExpiresAt, now + 39_000);
    renewedCount += 1;
    if (renewedCount === 2) signalBothRenewed();
    await bothRenewed;
    clockNow = now + 11_000;
    return { status: "completed", evidence: { tests: [{ name: "lease heartbeat acceptance", status: "passed" }] } };
  };
  const { worker, store } = fixture({
    handlers: { founder_task: handler, agent_task: handler },
    clock: () => clockNow
  });
  const result = await worker.runSprint("dmp-worker-sprint-001", { now });
  assert.equal(result.completed, 2);
  const final = await store.get("dmp-worker-sprint-001", owner);
  assert.ok(final.snapshot.tasks.every(task => task.status === "completed"));
  assert.ok(final.snapshot.tasks.every(task => task.events.some(event => event.type === "lease_renewed")));
});

test("founder delivery and agent improvement handlers genuinely overlap within the reserved two-track capacity", async () => {
  let active = 0;
  let peak = 0;
  let startedCount = 0;
  let signalStarted;
  let releaseHandlers;
  const bothStarted = new Promise(resolve => { signalStarted = resolve; });
  const release = new Promise(resolve => { releaseHandlers = resolve; });
  const handler = async () => {
    active += 1;
    peak = Math.max(peak, active);
    startedCount += 1;
    if (startedCount === 2) signalStarted();
    await release;
    active -= 1;
    return { status: "completed", evidence: { tests: [{ name: "overlap acceptance", status: "passed" }] } };
  };
  const { worker, store } = fixture({
    handlers: { founder_task: handler, agent_task: handler }
  });
  const run = worker.runSprint("dmp-worker-sprint-001", { now });
  const overlap = await Promise.race([
    bothStarted.then(() => true),
    new Promise(resolve => setTimeout(() => resolve(false), 1500))
  ]);
  assert.equal(overlap, true, "both tracks must enter their handlers before either is released");
  assert.equal(active, 2);
  releaseHandlers();
  const result = await run;
  assert.equal(result.completed, 2);
  assert.equal(peak, 2);
  const final = await store.get("dmp-worker-sprint-001", owner);
  assert.ok(final.snapshot.tasks.every(task => task.status === "completed"));
});


test("a restarted worker revalidates persisted Guardian receipts before resuming unfinished work", async () => {
  const { store, row, guardianAuditStore } = fixture();
  const firstWorker = createTestWorker({
    store, workerId: "dmp-restart-first", ownerId: owner, capabilityRegistry,
    guardianAuditStore, leaseMs: 1_000,
    handlers: {
      founder_task: async () => ({ status: "completed", evidence: { tests: [{ name: "founder-ci", status: "passed" }] } }),
      agent_task: async () => ({ status: "running", message: "Mission B is still executing at the restart boundary." })
    }
  });
  const first = await firstWorker.runSprint("dmp-worker-sprint-001", { now });
  assert.equal(first.completed, 1);
  const founder = row.snapshot.tasks.find(task => task.track === "founder_delivery");
  assert.equal(founder.status, "completed");
  assert.ok(founder.guardianReceipt?.auditRecordHash, "the founder completion receipt must be persisted with the sprint");

  const restartedWorker = createTestWorker({
    store, workerId: "dmp-restart-second", ownerId: owner, capabilityRegistry,
    guardianAuditStore, leaseMs: 1_000,
    handlers: {
      founder_task: async () => { throw new Error("a completed founder task must not be rerun"); },
      agent_task: async () => ({ status: "completed", evidence: { tests: [{ name: "mission-b-ci", status: "passed" }] } })
    }
  });
  const resumed = await restartedWorker.runSprint("dmp-worker-sprint-001", { now: now + 1_001 });
  assert.equal(resumed.completed, 1);
  assert.ok(row.snapshot.tasks.every(task => task.status === "completed"));
  assert.ok(row.snapshot.tasks.every(task => task.guardianReceipt?.auditRecordHash));

  row.snapshot.tasks.find(task => task.track === "founder_delivery").guardianReceipt.auditRecordHash = "f".repeat(64);
  const tamperCheckingWorker = createTestWorker({
    store, workerId: "dmp-restart-tamper-check", ownerId: owner, capabilityRegistry,
    guardianAuditStore, handlers: {}
  });
  await assert.rejects(() => tamperCheckingWorker.runSprint("dmp-worker-sprint-001", { now: now + 2 }), /audit receipt|valid chain|mismatched/i);
});


test("DMP worker delegates completion evidence to the injected independent GUARDIAN process", async () => {
  const { store, guardianAuditStore } = fixture();
  let reviewCalls = 0;
  const worker = createTestWorker({
    store,
    workerId: "dmp-worker-independent-guardian",
    ownerId: owner,
    capabilityRegistry,
    guardianAuditStore,
    guardianReviewer: async request => {
      reviewCalls++;
      assert.ok(request.task.taskId);
      assert.ok(request.evidence.tests.every(item => item.status === "passed"));
      return reviewDmpTaskCompletion(request);
    },
    handlers: {
      founder_task: async () => ({ status: "completed", evidence: { tests: [{ name: "founder evidence", status: "passed" }] } }),
      agent_task: async () => ({ status: "completed", evidence: { tests: [{ name: "agent evidence", status: "passed" }] } })
    },
    maxClaims: 2,
    leaseMs: 30_000,
    clock: () => now
  });
  const result = await worker.runSprint("dmp-worker-sprint-001", { now });
  assert.equal(reviewCalls, 2, "each completed mission must be reviewed by the injected Guardian boundary");
  assert.equal(result.completed, 2);
  assert.ok(result.outcomes.every(item => item.outcome === "completed_guardian_verified"));
});

test("DMP recovery rotates across owners before taking a second sprint from one owner", () => {
  const ownerA = "00000000-0000-4000-8000-000000000001";
  const ownerB = "00000000-0000-4000-8000-000000000002";
  const row = (requested_by, sprintId) => ({
    requested_by,
    snapshot: { ownerId: requested_by, sprintId }
  });
  const selected = selectFairActiveDmpSprintRows([
    row(ownerA, "owner-a-sprint-0001"),
    row(ownerA, "owner-a-sprint-0002"),
    row(ownerA, "owner-a-sprint-0003"),
    row(ownerB, "owner-b-sprint-0001"),
    row(ownerB, "owner-b-sprint-0002")
  ], 4);
  assert.deepEqual(selected.map(item => item.snapshot.sprintId), [
    "owner-a-sprint-0001",
    "owner-b-sprint-0001",
    "owner-a-sprint-0002",
    "owner-b-sprint-0002"
  ]);
  assert.equal(selectFairActiveDmpSprintRows([
    row(ownerA, "owner-a-sprint-0004"),
    { requested_by: ownerB, snapshot: { ownerId: ownerA, sprintId: "cross-owner-invalid" } }
  ], 5).length, 1);
  assert.throws(() => selectFairActiveDmpSprintRows([], 0), /between 1 and 10/);
});

test("active DMP recovery admits two fair sprints concurrently and never exceeds its configured bound", async () => {
  const sprintRows = ["parallel-1", "parallel-2", "parallel-3"].map((id, index) => {
    const snapshot = createDualMissionSprint({
      sprintId: id, ownerId: owner, maxConcurrency: 2,
      createdAt: new Date(now + index).toISOString(),
      founderMission: { missionId: id + "-founder", tasks: [
        { taskId: id + "-founder-task", kind: "founder_task", objective: "Founder task." }
      ] },
      agentImprovementMission: { missionId: id + "-agent", tasks: [
        { taskId: id + "-agent-task", kind: "agent_task", objective: "Agent task.", agentRole: "EVO" }
      ] }
    });
    return { requested_by: owner, revision: 0, snapshot };
  });
  const rows = new Map(sprintRows.map(row => [row.snapshot.sprintId, structuredClone(row)]));
  const store = {
    async listActive() { return [...rows.values()].map(row => structuredClone(row)); },
    async get(id, ownerId) {
      const row = rows.get(id);
      if (!row || ownerId !== owner) throw new Error("not found for this owner");
      return structuredClone(row);
    },
    async save(next, expectedRevision, ownerId) {
      const row = rows.get(next.sprintId);
      if (!row || ownerId !== owner || row.revision !== expectedRevision) throw new Error("DMP sprint revision conflict");
      const saved = { requested_by: owner, revision: next.revision, snapshot: structuredClone(next) };
      rows.set(next.sprintId, saved);
      return structuredClone(saved);
    }
  };
  let release;
  const gate = new Promise(resolve => { release = resolve; });
  let signalStarted;
  const started = new Promise(resolve => { signalStarted = resolve; });
  const startedSprints = new Set();
  const handler = async (_task, context) => {
    startedSprints.add(context.sprintId);
    if (startedSprints.size >= 2) signalStarted();
    await gate;
    return { status: "blocked", message: "Bounded concurrency test." };
  };
  const run = runActiveDmpSprints({
    guardianReviewer: testGuardianReviewer, store, workerId: "dmp-parallel-recovery",
    capabilityRegistry, guardianAuditStore: { async verify(){ return { valid: true, count: 0 }; } },
    handlers: { founder_task: handler, agent_task: handler },
    maxSprintsPerCycle: 3, maxConcurrentSprints: 2, maxClaims: 2, now
  });
  const admitted = await Promise.race([started.then(() => true), new Promise(resolve => setTimeout(() => resolve(false), 1500))]);
  assert.equal(admitted, true, "two separate sprints should start before either is released");
  assert.equal(startedSprints.size, 2, "third sprint must wait for a concurrency slot");
  release();
  const result = await run;
  assert.equal(result.scanned, 3);
  assert.equal(result.processed, 3);
  assert.deepEqual(result.outcomes.map(item => item.sprintId), ["parallel-1", "parallel-2", "parallel-3"]);
});

test("active DMP recovery validates the bounded concurrent-sprint limit", async () => {
  await assert.rejects(() => runActiveDmpSprints({
    guardianReviewer: testGuardianReviewer, store: { listActive: async () => [] },
    workerId: "worker", handlers: {}, maxConcurrentSprints: 5
  }), /concurrent sprint limit/);
});
