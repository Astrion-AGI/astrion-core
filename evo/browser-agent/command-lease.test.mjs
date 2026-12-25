import test from "node:test";
import assert from "node:assert/strict";
import { createCommandLeaseGuard } from "./command-lease.mjs";

function fakeTimer() {
  let callback;
  let cleared = false;
  return {
    setIntervalImpl(fn) { callback = fn; return { unref() {} }; },
    clearIntervalImpl() { cleared = true; },
    async tick() { await callback(); },
    get cleared() { return cleared; }
  };
}

const row = { id: "command-lease-test-001", lease_token: "fenced-test-token-001" };

test("keeps the command active while the database renews its lease", async () => {
  const timer = fakeTimer();
  const guard = createCommandLeaseGuard({
    row, heartbeat: async claimed => claimed.id === row.id,
    setIntervalImpl: timer.setIntervalImpl, clearIntervalImpl: timer.clearIntervalImpl
  });
  await timer.tick();
  guard.assertActive();
  assert.equal(guard.lost, false);
  guard.stop();
  assert.equal(timer.cleared, true);
});

test("aborts once when the database refuses a lease renewal", async () => {
  const timer = fakeTimer();
  let notifications = 0;
  const guard = createCommandLeaseGuard({
    row, heartbeat: async () => false, onLeaseLost: () => notifications++,
    setIntervalImpl: timer.setIntervalImpl, clearIntervalImpl: timer.clearIntervalImpl
  });
  await timer.tick();
  assert.equal(guard.signal.aborted, true);
  assert.equal(guard.lost, true);
  assert.match(guard.reason.message, /refused/i);
  assert.equal(notifications, 1);
  assert.equal(timer.cleared, true);
  assert.throws(() => guard.assertActive(), /refused/i);
});

test("aborts when heartbeat fails and preserves the original error", async () => {
  const timer = fakeTimer();
  const failure = new Error("temporary database failure");
  const guard = createCommandLeaseGuard({
    row, heartbeat: async () => { throw failure; },
    setIntervalImpl: timer.setIntervalImpl, clearIntervalImpl: timer.clearIntervalImpl
  });
  await timer.tick();
  assert.equal(guard.signal.aborted, true);
  assert.equal(guard.reason, failure);
  assert.throws(() => guard.assertActive(), /temporary database failure/);
});

test("does not run overlapping heartbeats", async () => {
  const timer = fakeTimer();
  let release;
  let calls = 0;
  const guard = createCommandLeaseGuard({
    row, heartbeat: async () => { calls++; await new Promise(resolve => { release = resolve; }); return true; },
    setIntervalImpl: timer.setIntervalImpl, clearIntervalImpl: timer.clearIntervalImpl
  });
  const first = timer.tick();
  await Promise.resolve();
  await timer.tick();
  assert.equal(calls, 1);
  release();
  await first;
  guard.stop();
});

test("stopping the guard prevents future heartbeat work", async () => {
  const timer = fakeTimer();
  let calls = 0;
  const guard = createCommandLeaseGuard({
    row, heartbeat: async () => { calls++; return true; },
    setIntervalImpl: timer.setIntervalImpl, clearIntervalImpl: timer.clearIntervalImpl
  });
  guard.stop();
  await timer.tick();
  assert.equal(calls, 0);
  assert.equal(guard.signal.aborted, false);
});

test("refuses a claim that has no database fencing token", () => {
  assert.throws(() => createCommandLeaseGuard({
    row: { id: row.id }, heartbeat: async () => true
  }), /no fencing token/i);
});
