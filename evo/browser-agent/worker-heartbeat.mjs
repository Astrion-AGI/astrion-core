// Durable process-presence heartbeat for E.V.O. workers.
// A worker is considered online only while its short lease is being renewed.
export function startWorkerHeartbeat({
  workerKind, instanceId, send, runtimeName = workerKind === "codespace" ? "codespaces" : workerKind === "local_agent" ? "local_supervised" : "github_actions", capabilities = [], maxConcurrency = 1, getCurrentLoad = () => 0, intervalMs = 30_000, onError = () => {}
}) {
  if (!["codespace", "hosted_controller", "local_agent"].includes(workerKind) ||
      typeof instanceId !== "string" || !/^[0-9a-f-]{36}$/i.test(instanceId) ||
      typeof send !== "function" || !["github_actions", "codespaces", "local_supervised"].includes(runtimeName) ||
      !Array.isArray(capabilities) || capabilities.length > 32 || capabilities.some(value => typeof value !== "string" || value.length < 1 || value.length > 64) ||
      !Number.isSafeInteger(maxConcurrency) || maxConcurrency < 1 || maxConcurrency > 32 || typeof getCurrentLoad !== "function" ||
      !Number.isSafeInteger(intervalMs) || intervalMs < 1 ||
      typeof onError !== "function") {
    throw new Error("A valid worker identity, sender, interval and error callback are required.");
  }

  let stopped = false;
  let inFlight = false;
  let pending = Promise.resolve();
  let readyResolve, readyReject, readySettled = false;
  const ready = new Promise((resolve, reject) => { readyResolve = resolve; readyReject = reject; });

  const report = (status) => send({
    workerKind,
    instanceId,
    status,
    runtimeName,
    capabilities,
    currentLoad: Math.max(0, Math.min(32, Number(getCurrentLoad()) || 0)),
    maxConcurrency,
    details: { process: "evo-control-worker" }
  });

  const tick = () => {
    if (stopped || inFlight) return;
    inFlight = true;
    pending = (async () => {
      try {
        await report("online");
        if (!readySettled) { readySettled = true; readyResolve(); }
      } catch (error) {
        if (!readySettled) { readySettled = true; readyReject(error); }
        try { onError(error, workerKind); } catch {}
      } finally {
        inFlight = false;
      }
    })();
  };

  const timer = setInterval(tick, intervalMs);
  timer.unref?.();
  tick();

  const stopWorkerHeartbeat = async function stopWorkerHeartbeat() {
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
  // Callers must await initial registration before claiming any queue work.
  stopWorkerHeartbeat.ready = ready;
  return stopWorkerHeartbeat;
}
