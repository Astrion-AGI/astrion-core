import test from "node:test";
import assert from "node:assert/strict";
import { startWorkerHeartbeat } from "./worker-heartbeat.mjs";

const wait = (ms) => new Promise(resolve => setTimeout(resolve, ms));
const identity = {
  workerKind: "codespace",
  instanceId: "dc1b9fb0-92bb-4227-ad7c-41191bafcc25"
};

test("worker heartbeat announces online immediately and offline on clean stop", async () => {
  const events = [];
  const stop = startWorkerHeartbeat({
    ...identity,
    intervalMs: 10,
    send: async event => { events.push(event); }
  });
  await wait(25);
  await stop();
  assert.equal(events[0].status, "online");
  assert.equal(events.at(-1).status, "offline");
  assert.ok(events.filter(event => event.status === "online").length >= 2);
  assert.ok(events.every(event => event.instanceId === identity.instanceId));
});

test("worker heartbeat does not overlap slow renewals", async () => {
  let active = 0;
  let maximumActive = 0;
  const stop = startWorkerHeartbeat({
    ...identity,
    intervalMs: 5,
    send: async event => {
      if (event.status === "offline") return;
      active += 1;
      maximumActive = Math.max(maximumActive, active);
      await wait(20);
      active -= 1;
    }
  });
  await wait(35);
  await stop();
  assert.equal(maximumActive, 1);
});

test("heartbeat errors are reported and later ticks continue", async () => {
  let attempts = 0;
  const errors = [];
  const stop = startWorkerHeartbeat({
    ...identity,
    intervalMs: 10,
    send: async event => {
      if (event.status === "offline") return;
      attempts += 1;
      if (attempts === 1) throw new Error("temporary outage");
    },
    onError: error => errors.push(error.message)
  });
  await wait(30);
  await stop();
  assert.ok(attempts >= 2);
  assert.deepEqual(errors, ["temporary outage"]);
});


test("disabled presence heartbeat makes no RPC calls before its migration is verified", async () => {
  const events = [];
  const stop = startWorkerHeartbeat({
    ...identity,
    enabled: false,
    send: async event => { events.push(event); }
  });
  await wait(25);
  await stop();
  assert.deepEqual(events, []);
});

test("rejects invalid worker identities", () => {
  assert.throws(() => startWorkerHeartbeat({
    ...identity, workerKind: "unknown", send: async () => {}
  }), /valid worker identity/);
});
