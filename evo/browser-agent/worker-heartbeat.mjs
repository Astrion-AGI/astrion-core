// Durable process-presence heartbeat for E.V.O. workers.
// A worker is considered online only while its short lease is being renewed.
export function startWorkerHeartbeat({
  workerKind, instanceId, send, intervalMs = 30_000, onError = () => {}
}) {
  if (!["codespace", "hosted_controller"].includes(workerKind) ||
      typeof instanceId !== "string" || !/^[0-9a-f-]{36}$/i.test(instanceId) ||
      typeof send !== "function" || !Number.isSafeInteger(intervalMs) || intervalMs < 1 ||
      typeof onError !== "function") {
    throw new Error("A valid worker identity, sender, interval and error callback are required.");
  }

  let stopped = false;
  let inFlight = false;
  let pending = Promise.resolve();

  const report = (status) => send({
    workerKind,
    instanceId,
    status,
    details: { process: "evo-control-worker" }
  });

  const tick = () => {
    if (stopped || inFlight) return;
    inFlight = true;
    pending = (async () => {
      try {
        await report("online");
      } catch (error) {
        try { onError(error, workerKind); } catch {}
      } finally {
        inFlight = false;
      }
    })();
  };

  const timer = setInterval(tick, intervalMs);
  timer.unref?.();
  tick();

  return async function stopWorkerHeartbeat() {
    if (stopped) return;
    stopped = true;
    clearInterval(timer);
    await pending;
    try {
      await report("offline");
    } catch (error) {
      try { onError(error, workerKind); } catch {}
    }
  };
}
