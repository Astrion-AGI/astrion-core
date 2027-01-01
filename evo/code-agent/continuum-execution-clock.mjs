import { performance } from "node:perf_hooks";

const LABEL = /^[a-z][a-z0-9_]{1,39}$/;

export function createContinuumExecutionClock({ now = () => performance.now() } = {}) {
  if (typeof now !== "function") throw new Error("CONTINUUM execution clock requires a monotonic time source.");
  let activeExecutionTimeMs = 0;
  let operationCount = 0;
  const breakdown = Object.create(null);

  return Object.freeze({
    async measure(label, operation) {
      if (typeof label !== "string" || !LABEL.test(label) || typeof operation !== "function") {
        throw new Error("CONTINUUM execution measurement requires a safe label and an operation.");
      }
      const startedAt = now();
      if (!Number.isFinite(startedAt)) throw new Error("CONTINUUM monotonic clock returned an invalid start time.");
      try {
        return await operation();
      } finally {
        const endedAt = now();
        if (!Number.isFinite(endedAt) || endedAt < startedAt) {
          throw new Error("CONTINUUM monotonic clock moved backwards or returned an invalid end time.");
        }
        const durationMs = endedAt - startedAt;
        activeExecutionTimeMs += durationMs;
        operationCount += 1;
        const current = breakdown[label] || { count: 0, durationMs: 0 };
        breakdown[label] = { count: current.count + 1, durationMs: current.durationMs + durationMs };
      }
    },
    snapshot() {
      const normalizedBreakdown = Object.fromEntries(
        Object.entries(breakdown).sort(([left], [right]) => left.localeCompare(right))
          .map(([label, value]) => [label, {
            count: value.count,
            durationMs: Math.round(value.durationMs * 1000) / 1000
          }])
      );
      return Object.freeze({
        activeExecutionTimeMeasured: operationCount > 0,
        activeExecutionTimeMs: Math.round(activeExecutionTimeMs * 1000) / 1000,
        operationCount,
        method: "Sum of monotonic elapsed time around explicitly instrumented awaited operations; excludes idle polling, sleeps, heartbeat timers and uninstrumented setup/teardown.",
        breakdown: normalizedBreakdown
      });
    }
  });
}
