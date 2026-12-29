import test from "node:test";
import assert from "node:assert/strict";
import { evaluateWorkerHealth } from "./sentry-worker-health.mjs";

const now = 1_800_000_000_000;
const healthy = {
  workerId: "evo-codespace-control",
  heartbeatAt: now - 1000,
  cycleStartedAt: now - 10_000,
  activeLeases: 0,
  maxLeaseMs: 120_000,
  persistentStoreVerified: true,
  guardianAvailable: true,
  ownerApprovalPending: false
};

test("worker heartbeat maps to a healthy Sentry snapshot", () => {
  const report = evaluateWorkerHealth(healthy, { now });
  assert.equal(report.status, "healthy");
  assert.equal(report.healthyWorkers, 1);
});

test("missing, malformed or stale worker heartbeats fail closed", () => {
  assert.equal(evaluateWorkerHealth(null, { now }).status, "blocked");
  assert.equal(evaluateWorkerHealth({ ...healthy, heartbeatAt: now - 100_000 }, { now }).status, "blocked");
  assert.equal(evaluateWorkerHealth({ ...healthy, activeLeases: -1 }, { now }).status, "blocked");
});

test("Sentry blocks unverified persistence or unavailable Guardian", () => {
  assert.equal(evaluateWorkerHealth({ ...healthy, persistentStoreVerified: false }, { now }).status, "blocked");
  assert.equal(evaluateWorkerHealth({ ...healthy, guardianAvailable: false }, { now }).status, "blocked");
});

test("Sentry blocks excess leases and restart storms but degrades on owner approval", () => {
  assert.equal(evaluateWorkerHealth({ ...healthy, activeLeases: 2 }, { now }).status, "blocked");
  assert.equal(evaluateWorkerHealth(healthy, { now, consecutiveRestarts: 5 }).status, "blocked");
  const paused = evaluateWorkerHealth({ ...healthy, ownerApprovalPending: true }, { now });
  assert.equal(paused.status, "degraded");
  assert.equal(paused.authority.mayApprove, false);
});
