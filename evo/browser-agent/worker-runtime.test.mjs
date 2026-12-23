import test from "node:test";
import assert from "node:assert/strict";
import {
  DEFAULT_WORKER_RUNTIME_MS, MIN_WORKER_RUNTIME_MS, MAX_WORKER_RUNTIME_MS,
  WORKER_COMMAND_RESERVE_MS, getWorkerRuntimeMs, shouldStopBeforeClaim
} from "./worker-runtime.mjs";

test("worker runtime uses a safe default and clamps configured limits", () => {
  assert.equal(getWorkerRuntimeMs(undefined), DEFAULT_WORKER_RUNTIME_MS);
  assert.equal(getWorkerRuntimeMs("not-a-number"), DEFAULT_WORKER_RUNTIME_MS);
  assert.equal(getWorkerRuntimeMs(String(MIN_WORKER_RUNTIME_MS - 1)), MIN_WORKER_RUNTIME_MS);
  assert.equal(getWorkerRuntimeMs(String(MAX_WORKER_RUNTIME_MS + 1)), MAX_WORKER_RUNTIME_MS);
  assert.equal(getWorkerRuntimeMs("90000"), 90000);
});

test("worker stops claiming before the final command-completion reserve", () => {
  const startedAt = 1000;
  const runtime = 180000;
  assert.equal(shouldStopBeforeClaim(startedAt, startedAt + 119999, runtime), false);
  assert.equal(shouldStopBeforeClaim(startedAt, startedAt + 120000, runtime), true);
  assert.equal(shouldStopBeforeClaim(startedAt, startedAt + runtime, runtime), true);
  assert.equal(shouldStopBeforeClaim(startedAt, startedAt + 120000, runtime, 30000), false);
  assert.equal(WORKER_COMMAND_RESERVE_MS, 60000);
});
