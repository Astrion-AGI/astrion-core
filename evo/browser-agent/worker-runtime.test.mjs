import test from "node:test";
import assert from "node:assert/strict";
import {
  DEFAULT_WORKER_RUNTIME_MS, MIN_WORKER_RUNTIME_MS, MAX_WORKER_RUNTIME_MS,
  WORKER_COMMAND_RESERVE_MS, getWorkerRuntimeMs, shouldStopBeforeClaim,
  startCommandLeaseHeartbeat
} from "./worker-runtime.mjs";

const wait = (ms) => new Promise(resolve => setTimeout(resolve, ms));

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

test("hosted controller and Codespace agent claim separate command queues", async () => {
  const { getWorkerClaimRpc } = await import("./worker-runtime.mjs");
  assert.equal(getWorkerClaimRpc(), "rpc/evo_claim_command");
  assert.equal(getWorkerClaimRpc("codespace"), "rpc/evo_claim_command");
  assert.equal(getWorkerClaimRpc("hosted_controller"), "rpc/evo_claim_controller_command");
  assert.equal(getWorkerClaimRpc("unknown"), "rpc/evo_claim_command");
});

test("long-running commands renew their lease until completion", async () => {
  let renewals = 0;
  const stop = startCommandLeaseHeartbeat({
    commandId: "dc1b9fb0-92bb-4227-ad7c-41191bafcc25",
    intervalMs: 1000,
    renew: async () => { renewals += 1; return true; }
  });
  // Exercise the real timer without waiting a full production interval by
  // using a bounded test-only interval through the exported helper.
  await stop();
  assert.equal(renewals, 0);

  let calls = 0;
  const stopFast = startCommandLeaseHeartbeat({
    commandId: "dc1b9fb0-92bb-4227-ad7c-41191bafcc25",
    intervalMs: 1000,
    renew: async () => { calls += 1; return true; }
  });
  // The minimum interval is intentionally one second; one tick proves renewal.
  await wait(1050);
  await stopFast();
  assert.equal(calls, 1);
});

test("a lost lease stops further heartbeat attempts", async () => {
  let calls = 0;
  let lost = 0;
  const stop = startCommandLeaseHeartbeat({
    commandId: "dc1b9fb0-92bb-4227-ad7c-41191bafcc25",
    intervalMs: 1000,
    renew: async () => { calls += 1; return false; },
    onLeaseLost: () => { lost += 1; }
  });
  await wait(1050);
  await stop();
  assert.equal(calls, 1);
  assert.equal(lost, 1);
});
