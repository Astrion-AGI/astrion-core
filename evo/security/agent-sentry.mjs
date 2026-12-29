/**
 * ASTRION SENTRY — independent, deterministic agent-cycle watchdog.
 * Sentry observes execution health; it never executes tasks, grants authority,
 * changes policy, or treats an AI/model verdict as operational evidence.
 */
const MAX_WORKERS = 32;
const MAX_RESTARTS = 20;
const MAX_LEASE_MS = 15 * 60_000;

function finite(value) { return typeof value === "number" && Number.isFinite(value); }
function issue(code, severity, detail) { return Object.freeze({ code, severity, detail }); }

export function evaluateSentrySnapshot(snapshot, {
  now = Date.now(), heartbeatGraceMs = 90_000, maxCycleMs = 5 * 60_000,
  maxConsecutiveRestarts = 5, maxActiveLeases = 16
} = {}) {
  if (!snapshot || typeof snapshot !== "object" || Array.isArray(snapshot)) {
    throw new Error("Sentry requires a structured runtime snapshot.");
  }
  if (!finite(now) || !finite(heartbeatGraceMs) || heartbeatGraceMs < 1 ||
      !finite(maxCycleMs) || maxCycleMs < 1 ||
      !Number.isInteger(maxConsecutiveRestarts) || maxConsecutiveRestarts < 1 ||
      !Number.isInteger(maxActiveLeases) || maxActiveLeases < 1 || maxActiveLeases > MAX_WORKERS) {
    throw new Error("Sentry limits are invalid.");
  }
  const workers = snapshot.workers;
  if (!Array.isArray(workers) || workers.length > MAX_WORKERS) {
    throw new Error("Sentry worker inventory is missing or exceeds its bound.");
  }
  const findings = [];
  if (workers.length === 0) findings.push(issue("no_workers_available", "warning", "No worker is currently available to perform queued work."));
  let healthyWorkers = 0;
  let blockedWorkers = 0;
  let activeLeases = 0;

  for (const worker of workers) {
    if (!worker || typeof worker.id !== "string" || !worker.id.trim() ||
        !finite(worker.heartbeatAt) || !finite(worker.consecutiveRestarts) ||
        !Number.isInteger(worker.consecutiveRestarts) || worker.consecutiveRestarts < 0 ||
        !finite(worker.cycleStartedAt) || !finite(worker.activeLeases) ||
        !Number.isInteger(worker.activeLeases) || worker.activeLeases < 0 ||
        !finite(worker.maxLeaseMs) || worker.maxLeaseMs < 1 || worker.maxLeaseMs > MAX_LEASE_MS) {
      findings.push(issue("invalid_worker_telemetry", "critical", "Worker telemetry is incomplete or outside safe bounds."));
      blockedWorkers++;
      continue;
    }
    activeLeases += worker.activeLeases;
    const heartbeatAge = now - worker.heartbeatAt;
    const cycleAge = now - worker.cycleStartedAt;
    if (heartbeatAge < 0) {
      findings.push(issue("future_heartbeat", "critical", "Worker heartbeat is ahead of the watchdog clock."));
      blockedWorkers++;
    } else if (heartbeatAge > heartbeatGraceMs) {
      findings.push(issue("stale_heartbeat", "critical", "Worker heartbeat exceeded the permitted grace period."));
      blockedWorkers++;
    } else if (worker.consecutiveRestarts >= maxConsecutiveRestarts) {
      findings.push(issue("restart_storm", "critical", "Worker reached the consecutive-restart safety threshold."));
      blockedWorkers++;
    } else if (cycleAge < 0 || cycleAge > maxCycleMs) {
      findings.push(issue("cycle_timeout", "warning", "Worker cycle duration is outside the permitted window."));
      blockedWorkers++;
    } else {
      healthyWorkers++;
    }
  }

  if (activeLeases > maxActiveLeases) {
    findings.push(issue("lease_capacity_exceeded", "critical", "Active task leases exceed the configured global limit."));
  }
  if (snapshot.persistentStoreVerified !== true) {
    findings.push(issue("persistence_unverified", "critical", "Durable state cannot be assumed without a verified persistent-store signal."));
  }
  if (snapshot.guardianAvailable !== true) {
    findings.push(issue("guardian_unavailable", "critical", "Independent GUARDIAN oversight is unavailable."));
  }
  if (snapshot.ownerApprovalPending === true) {
    findings.push(issue("owner_approval_pending", "warning", "Execution is paused at an owner-approval boundary."));
  }

  const critical = findings.some(item => item.severity === "critical");
  const warning = findings.some(item => item.severity === "warning");
  const status = critical ? "blocked" : warning ? "degraded" : "healthy";
  return Object.freeze({
    schemaVersion: 1,
    observedAt: new Date(now).toISOString(),
    status,
    healthyWorkers,
    blockedWorkers,
    activeLeases,
    findings: Object.freeze(findings),
    authority: Object.freeze({
      mayExecute: false, mayRestartWorkers: false, mayApprove: false,
      mayChangePolicy: false, requiresOwnerApprovalForRecovery: true
    })
  });
}

export const SENTRY_LIMITS = Object.freeze({
  maxWorkers: MAX_WORKERS,
  maxConsecutiveRestarts: MAX_RESTARTS,
  maxLeaseMs: MAX_LEASE_MS,
  observesOnly: true,
  independentOfModelVerdicts: true
});

/** Decide whether an exited worker may be restarted. This is policy only. */
export function evaluateRestartDirective({ exitCode, consecutiveFailures, baseDelayMs = 5000, maxDelayMs = 30_000, maxFailures = 8 } = {}) {
  if (exitCode !== null && exitCode !== undefined && !Number.isInteger(exitCode)) throw new Error("Worker exit code is invalid.");
  if (!Number.isInteger(consecutiveFailures) || consecutiveFailures < 0 || !Number.isInteger(baseDelayMs) || baseDelayMs < 1000 || !Number.isInteger(maxDelayMs) || maxDelayMs < baseDelayMs || !Number.isInteger(maxFailures) || maxFailures < 1 || maxFailures > MAX_RESTARTS) throw new Error("Worker restart limits are invalid.");
  if (exitCode === 2) return Object.freeze({ action: "stop", delayMs: 0, reason: "configuration_missing" });
  if (consecutiveFailures >= maxFailures) return Object.freeze({ action: "stop", delayMs: 0, reason: "restart_budget_exhausted" });
  const exponent = Math.min(consecutiveFailures, 20);
  return Object.freeze({ action: "restart", delayMs: Math.min(maxDelayMs, baseDelayMs * (2 ** exponent)), reason: exitCode === 0 ? "worker_cycle_completed" : "worker_cycle_failed" });
}