const DEFAULT_HEARTBEAT_INTERVAL_MS = 45_000;

export function startEngineeringTaskHeartbeat({
  store, taskId, workerId, leaseToken, onLeaseLost,
  intervalMs = DEFAULT_HEARTBEAT_INTERVAL_MS,
  setIntervalImpl = setInterval,
  clearIntervalImpl = clearInterval
} = {}) {
  if (!store || typeof store.heartbeat !== "function" ||
      typeof taskId !== "string" || typeof workerId !== "string" ||
      typeof leaseToken !== "string" || typeof onLeaseLost !== "function" ||
      !Number.isInteger(intervalMs) || intervalMs < 1_000 || intervalMs > 120_000 ||
      typeof setIntervalImpl !== "function" || typeof clearIntervalImpl !== "function") {
    throw new Error("A fenced engineering lease heartbeat requires its store, task, worker, token and callback.");
  }

  let stopped = false;
  let inFlight = false;
  let lost = false;
  let timer;
  const stop = () => {
    if (stopped) return;
    stopped = true;
    clearIntervalImpl(timer);
  };
  const lose = error => {
    if (lost || stopped) return;
    lost = true;
    stop();
    onLeaseLost(error instanceof Error ? error : new Error("Engineering task lease renewal was refused."));
  };

  timer = setIntervalImpl(async () => {
    if (stopped || lost || inFlight) return;
    inFlight = true;
    try {
      const renewed = await store.heartbeat(taskId, workerId, leaseToken);
      if (renewed !== true) lose(new Error("Engineering task lease renewal was refused; the worker has lost ownership."));
    } catch (error) {
      lose(error);
    } finally {
      inFlight = false;
    }
  }, intervalMs);
  timer?.unref?.();
  return stop;
}

export const ENGINEERING_TASK_HEARTBEAT_POLICY = Object.freeze({
  intervalMs: DEFAULT_HEARTBEAT_INTERVAL_MS,
  leaseDurationMs: 180_000,
  requiresPerClaimToken: true,
  stopsAfterFirstFailure: true,
  preventsOverlappingRenewals: true
});
