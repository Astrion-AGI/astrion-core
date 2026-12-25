export const DEFAULT_WORKER_RUNTIME_MS = 180_000;
export const MIN_WORKER_RUNTIME_MS = 30_000;
export const MAX_WORKER_RUNTIME_MS = 240_000;
export const WORKER_COMMAND_RESERVE_MS = 60_000;

export function getWorkerRuntimeMs(value) {
  const parsed = typeof value === "string" && /^\d+$/.test(value) ? Number(value) : NaN;
  if (!Number.isSafeInteger(parsed)) return DEFAULT_WORKER_RUNTIME_MS;
  return Math.min(MAX_WORKER_RUNTIME_MS, Math.max(MIN_WORKER_RUNTIME_MS, parsed));
}

export function shouldStopBeforeClaim(startedAt, now, maxRuntimeMs, reserveMs = WORKER_COMMAND_RESERVE_MS) {
  return now - startedAt >= maxRuntimeMs - reserveMs;
}

// The hosted controller must never consume Codespace coding/browser tasks.
// The default worker runs inside the Codespace and owns all non-lifecycle work.
export function getWorkerClaimRpc(kind = "codespace") {
  return kind === "hosted_controller" ? "rpc/evo_claim_controller_command" : "rpc/evo_claim_command";
}

/**
 * The hosted controller is a bounded invocation, not a persistent process.
 * It may claim at most one engineering task per invocation; later tasks wait
 * for the next scheduled or event-triggered wake.
 */
export function shouldAttemptHostedEngineeringTask(enabled, claimAttempted) {
  return enabled === true && claimAttempted !== true;
}
