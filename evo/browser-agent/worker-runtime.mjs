export const DEFAULT_WORKER_RUNTIME_MS = 180_000;
export const MIN_WORKER_RUNTIME_MS = 30_000;
export const MAX_WORKER_RUNTIME_MS = 240_000;
export const WORKER_COMMAND_RESERVE_MS = 60_000;

export function getWorkerRuntimeMs(value) {
  const parsed = typeof value === "string" && /^\\d+$/.test(value) ? Number(value) : NaN;
  if (!Number.isSafeInteger(parsed)) return DEFAULT_WORKER_RUNTIME_MS;
  return Math.min(MAX_WORKER_RUNTIME_MS, Math.max(MIN_WORKER_RUNTIME_MS, parsed));
}

export function shouldStopBeforeClaim(startedAt, now, maxRuntimeMs, reserveMs = WORKER_COMMAND_RESERVE_MS) {
  return now - startedAt >= maxRuntimeMs - reserveMs;
}
