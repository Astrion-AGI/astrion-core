export function createCommandLeaseGuard({
  row,
  heartbeat,
  intervalMs = 30_000,
  onLeaseLost = () => {},
  setIntervalImpl = setInterval,
  clearIntervalImpl = clearInterval
}) {
  if (!row?.id) throw new Error("A claimed command row is required.");
  if (typeof row.lease_token !== "string" || !row.lease_token.trim()) throw new Error("The claimed command has no fencing token; refusing unfenced execution.");
  if (typeof heartbeat !== "function") throw new Error("A command lease heartbeat function is required.");
  if (!Number.isFinite(intervalMs) || intervalMs <= 0) throw new Error("Heartbeat interval must be positive.");

  const controller = new AbortController();
  let stopped = false;
  let pending = false;
  let lostError = null;

  const loseLease = reason => {
    if (lostError || stopped) return;
    lostError = reason instanceof Error ? reason : new Error("The command lease could not be renewed.");
    stopped = true;
    clearIntervalImpl(timer);
    controller.abort(lostError);
    onLeaseLost(lostError);
  };

  const timer = setIntervalImpl(async () => {
    if (stopped || pending) return;
    pending = true;
    try {
      const extended = await heartbeat(row);
      if (extended !== true) loseLease(new Error("The database refused to extend the command lease."));
    } catch (error) {
      loseLease(error);
    } finally {
      pending = false;
    }
  }, intervalMs);
  timer?.unref?.();

  return {
    signal: controller.signal,
    get lost() { return Boolean(lostError); },
    get reason() { return lostError; },
    assertActive() {
      if (lostError) throw lostError;
      if (controller.signal.aborted) throw controller.signal.reason || new Error("Command execution was aborted.");
    },
    stop() {
      if (stopped) return;
      stopped = true;
      clearIntervalImpl(timer);
    }
  };
}
