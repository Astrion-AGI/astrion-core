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
  await assert.rejects(stop.ready, /temporary outage/);
  await wait(30);
  await stop();
  assert.ok(attempts >= 2);
  assert.deepEqual(errors, ["temporary outage"]);
});

test("rejects invalid worker identities", () => {
  assert.throws(() => startWorkerHeartbeat({
    ...identity, workerKind: "unknown", send: async () => {}
  }), /valid worker identity/);
});

test("publishes runtime capabilities and bounded load with every heartbeat", async () => {
  const events = [];
  const stop = startWorkerHeartbeat({
    ...identity,
    runtimeName: "github_actions",
    capabilities: ["browser.navigate", "video.research"],
    maxConcurrency: 2,
    getCurrentLoad: () => 1,
    intervalMs: 1000,
    send: async event => { events.push(event); }
  });
  await stop();
  assert.equal(events[0].runtimeName, "github_actions");
  assert.deepEqual(events[0].capabilities, ["browser.navigate", "video.research"]);
  assert.equal(events[0].currentLoad, 1);
  assert.equal(events[0].maxConcurrency, 2);
});

test("accepts a local supervised worker instance", async () => {
  const events = [];
  const stop = startWorkerHeartbeat({
    workerKind: "local_agent",
    instanceId: "cccccccc-cccc-4ccc-8ccc-cccccccccccc",
    runtimeName: "local_supervised",
    capabilities: ["browser.navigate", "workspace.read"],
    send: async event => { events.push(event); }
  });
  await stop();
  assert.equal(events[0].workerKind, "local_agent");
  assert.equal(events[0].runtimeName, "local_supervised");
});


test("worker registration readiness resolves before queue claims and rejects on registry failure", async () => {
  const stop = startWorkerHeartbeat({
    ...identity,
    send: async event => {
      if (event.status === "online") throw new Error("registry unavailable");
    }
  });
  await assert.rejects(stop.ready, /registry unavailable/);
  await stop();
});


test("registration readiness resolves only after the online heartbeat succeeds", async () => {
  let release;
  let registered = false;
  const stop = startWorkerHeartbeat({
    ...identity,
    send: async event => {
      if (event.status !== "online") return;
      await new Promise(resolve => { release = resolve; });
      registered = true;
    }
  });
  let queueMayStart = false;
  stop.ready.then(() => { queueMayStart = true; });
  await wait(0);
  assert.equal(queueMayStart, false);
  release();
  await stop.ready;
  assert.equal(registered, true);
  assert.equal(queueMayStart, true);
  await stop();
});
