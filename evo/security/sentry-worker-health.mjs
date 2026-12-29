import { evaluateSentrySnapshot } from "./agent-sentry.mjs";

/** Map one private worker heartbeat to SENTRY's independent health contract. */
export function evaluateWorkerHealth(telemetry, {
  now = Date.now(), consecutiveRestarts = 0,
  heartbeatGraceMs = 90_000, maxCycleMs = 300_000,
  maxConsecutiveRestarts = 5, maxActiveLeases = 1
} = {}) {
  const source = telemetry && typeof telemetry === "object" && !Array.isArray(telemetry) ? telemetry : {};
  return evaluateSentrySnapshot({
    workers: [{
      id: typeof source.workerId === "string" ? source.workerId : "evo-hosted-control",
      heartbeatAt: Number.isFinite(source.heartbeatAt) ? source.heartbeatAt : Number.NaN,
      consecutiveRestarts,
      cycleStartedAt: Number.isFinite(source.cycleStartedAt) ? source.cycleStartedAt : Number.NaN,
      activeLeases: Number.isInteger(source.activeLeases) ? source.activeLeases : -1,
      maxLeaseMs: Number.isFinite(source.maxLeaseMs) ? source.maxLeaseMs : 120_000
    }],
    persistentStoreVerified: source.persistentStoreVerified === true,
    guardianAvailable: source.guardianAvailable === true,
    ownerApprovalPending: source.ownerApprovalPending === true
  }, { now, heartbeatGraceMs, maxCycleMs, maxConsecutiveRestarts, maxActiveLeases });
}
