import test from "node:test";
import assert from "node:assert/strict";
import { startEngineeringTaskHeartbeat, ENGINEERING_TASK_HEARTBEAT_POLICY } from "./engineering-lease.mjs";

function scheduler() {
  let callback;
  let cleared = false;
  return {
    get callback() { return callback; },
    get cleared() { return cleared; },
    setInterval(fn, ms) { assert.equal(ms, 45_000); callback = fn; return { unref() {} }; },
    clearInterval() { cleared = true; }
  };
}

test("renews using the exact task, worker and per-claim fencing token", async () => {
  const clock = scheduler();
  const calls = [];
  const stop = startEngineeringTaskHeartbeat({
    store: { async heartbeat(...args) { calls.push(args); return true; } },
    taskId: "task-lease-0001", workerId: "worker-01", leaseToken: "token-1",
    onLeaseLost() { assert.fail("active lease must not be reported lost"); },
    setIntervalImpl: clock.setInterval, clearIntervalImpl: clock.clearInterval
  });
  await clock.callback();
  assert.deepEqual(calls, [["task-lease-0001", "worker-01", "token-1"]]);
  stop();
  assert.equal(clock.cleared, true);
});

test("stops permanently and reports a refused renewal exactly once", async () => {
  const clock = scheduler();
  const lost = [];
  const stop = startEngineeringTaskHeartbeat({
    store: { async heartbeat() { return false; } },
    taskId: "task-lease-0001", workerId: "worker-01", leaseToken: "token-1",
    onLeaseLost(error) { lost.push(error.message); },
    setIntervalImpl: clock.setInterval, clearIntervalImpl: clock.clearInterval
  });
  await clock.callback();
  await clock.callback();
  assert.equal(clock.cleared, true);
  assert.equal(lost.length, 1);
  assert.match(lost[0], /refused/);
  stop();
});

test("stops after a heartbeat error and does not overlap in-flight renewals", async () => {
  const clock = scheduler();
  let resolve;
  let calls = 0;
  const lost = [];
  startEngineeringTaskHeartbeat({
    store: { heartbeat() { calls++; return new Promise((_, reject) => { resolve = () => reject(new Error("network failure")); }); } },
    taskId: "task-lease-0001", workerId: "worker-01", leaseToken: "token-1",
    onLeaseLost(error) { lost.push(error.message); },
    setIntervalImpl: clock.setInterval, clearIntervalImpl: clock.clearInterval
  });
  const first = clock.callback();
  await clock.callback();
  assert.equal(calls, 1);
  resolve();
  await first;
  assert.equal(clock.cleared, true);
  assert.deepEqual(lost, ["network failure"]);
});

test("publishes a bounded heartbeat interval relative to the database lease", () => {
  assert.equal(ENGINEERING_TASK_HEARTBEAT_POLICY.intervalMs < ENGINEERING_TASK_HEARTBEAT_POLICY.leaseDurationMs, true);
  assert.equal(ENGINEERING_TASK_HEARTBEAT_POLICY.requiresPerClaimToken, true);
});
