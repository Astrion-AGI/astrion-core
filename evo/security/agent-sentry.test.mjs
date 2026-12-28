import test from "node:test";
import assert from "node:assert/strict";
import { evaluateSentrySnapshot, SENTRY_LIMITS } from "./agent-sentry.mjs";

const now = 1_800_000_000_000;
const worker = {
  id: "evo-hosted-1", heartbeatAt: now - 1000, consecutiveRestarts: 0,
  cycleStartedAt: now - 5000, activeLeases: 1, maxLeaseMs: 120_000
};
const healthy = {
  workers: [worker], persistentStoreVerified: true, guardianAvailable: true,
  ownerApprovalPending: false
};

test("Sentry reports a verified healthy worker without gaining execution authority", () => {
  const result = evaluateSentrySnapshot(healthy, { now });
  assert.equal(result.status, "healthy");
  assert.equal(result.healthyWorkers, 1);
  assert.deepEqual(result.authority, {
    mayExecute: false, mayRestartWorkers: false, mayApprove: false,
    mayChangePolicy: false, requiresOwnerApprovalForRecovery: true
  });
});

test("Sentry blocks stale heartbeats, restart storms and unverified persistence", () => {
  const result = evaluateSentrySnapshot({
    ...healthy,
    workers: [{ ...worker, heartbeatAt: now - 100_000, consecutiveRestarts: 5 }],
    persistentStoreVerified: false
  }, { now, heartbeatGraceMs: 90_000, maxConsecutiveRestarts: 5 });
  assert.equal(result.status, "blocked");
  assert.ok(result.findings.some(item => item.code === "stale_heartbeat"));
  assert.ok(result.findings.some(item => item.code === "persistence_unverified"));
});

test("Sentry treats owner approval as a degraded pause, not a failure or permission", () => {
  const result = evaluateSentrySnapshot({ ...healthy, ownerApprovalPending: true }, { now });
  assert.equal(result.status, "degraded");
  assert.ok(result.findings.some(item => item.code === "owner_approval_pending"));
  assert.equal(result.authority.mayApprove, false);
});

test("Sentry blocks missing Guardian and excess lease capacity", () => {
  const result = evaluateSentrySnapshot({
    ...healthy, guardianAvailable: false,
    workers: [{ ...worker, activeLeases: 17 }]
  }, { now });
  assert.equal(result.status, "blocked");
  assert.ok(result.findings.some(item => item.code === "guardian_unavailable"));
  assert.ok(result.findings.some(item => item.code === "lease_capacity_exceeded"));
});

test("Sentry rejects malformed and unbounded telemetry", () => {
  assert.throws(() => evaluateSentrySnapshot(null, { now }), /structured runtime snapshot/);
  assert.throws(() => evaluateSentrySnapshot({ workers: Array(33).fill(worker) }, { now }), /exceeds its bound/);
  assert.equal(SENTRY_LIMITS.observesOnly, true);
});

test("Sentry bounds continuous worker restarts and stops on missing configuration", async () => {
  const { evaluateRestartDirective } = await import("./agent-sentry.mjs");
  assert.deepEqual(evaluateRestartDirective({ exitCode: 1, consecutiveFailures: 0 }), { action: "restart", delayMs: 5000, reason: "worker_cycle_failed" });
  assert.equal(evaluateRestartDirective({ exitCode: 1, consecutiveFailures: 3 }).delayMs, 30_000);
  assert.equal(evaluateRestartDirective({ exitCode: 0, consecutiveFailures: 0 }).reason, "worker_cycle_completed");
  assert.deepEqual(evaluateRestartDirective({ exitCode: 2, consecutiveFailures: 0 }), { action: "stop", delayMs: 0, reason: "configuration_missing" });
  assert.equal(evaluateRestartDirective({ exitCode: 1, consecutiveFailures: 8 }).reason, "restart_budget_exhausted");
});
test("Sentry independently detects restart storms and overlong cycles", () => {
  const restart = evaluateSentrySnapshot({ ...healthy, workers: [{ ...worker, consecutiveRestarts: 5 }] }, { now, maxConsecutiveRestarts: 5 });
  assert.equal(restart.status, "blocked");
  assert.ok(restart.findings.some(item => item.code === "restart_storm"));
  const timeout = evaluateSentrySnapshot({ ...healthy, workers: [{ ...worker, cycleStartedAt: now - 400_000 }] }, { now, maxCycleMs: 300_000 });
  assert.equal(timeout.status, "degraded");
  assert.ok(timeout.findings.some(item => item.code === "cycle_timeout"));
});
test("Sentry does not report a healthy system when no worker is available", () => {
  const result = evaluateSentrySnapshot({ ...healthy, workers: [] }, { now });
  assert.equal(result.status, "degraded");
  assert.ok(result.findings.some(item => item.code === "no_workers_available"));
});