import test from "node:test";
import assert from "node:assert/strict";
import { createCloudShellBridgeClient, runCloudShellWorker } from "./bridge-client.mjs";

const TOKEN = "a".repeat(64);
const TASK = {
  id: "11111111-1111-4111-8111-111111111111",
  task_id: "full_replica_transfer",
  lease_token: "22222222-2222-4222-8222-222222222222"
};

test("lease renewal RPC sends the paired device token and exact task lease fence", async () => {
  const calls = [];
  const client = createCloudShellBridgeClient({
    supabaseUrl: "https://example.supabase.co",
    anonKey: "public-key",
    fetchImpl: async (url, options) => {
      calls.push({ url, body: JSON.parse(options.body) });
      return new Response("true", { status: 200 });
    }
  });
  assert.equal(await client.renewTaskLease(TOKEN, TASK), true);
  assert.match(calls[0].url, /evo_cloud_shell_renew_task_lease$/);
  assert.deepEqual(calls[0].body, {
    p_device_token: TOKEN,
    p_task_id: TASK.id,
    p_lease_token: TASK.lease_token
  });
});

test("lease renewal rejects stale, revoked, or invalid lease responses", async () => {
  const client = createCloudShellBridgeClient({
    supabaseUrl: "https://example.supabase.co",
    anonKey: "public-key",
    fetchImpl: async () => new Response("false", { status: 200 })
  });
  await assert.rejects(client.renewTaskLease(TOKEN, TASK), error => error.code === "LEASE_LOST");
  await assert.rejects(client.renewTaskLease("bad", TASK), /invalid/);
});

test("worker renews a long-running task lease before completing it", async () => {
  const controller = new AbortController();
  const events = [];
  let renewals = 0;
  let completions = 0;
  let timerCallback;
  const client = {
    async heartbeat() { return true; },
    async claimTask() { return TASK; },
    async renewTaskLease(token, task) {
      assert.equal(token, TOKEN);
      assert.equal(task.id, TASK.id);
      renewals += 1;
      return true;
    },
    async completeTask() { completions += 1; return true; }
  };
  const runtime = {
    async runTask() {
      await timerCallback();
      controller.abort();
      return { status: "verified" };
    }
  };
  const result = await runCloudShellWorker({
    client, runtime, deviceToken: TOKEN, signal: controller.signal,
    setIntervalImpl(callback) { timerCallback = callback; return 7; },
    clearIntervalImpl(id) { assert.equal(id, 7); },
    onEvent(event) { events.push(event); }
  });
  assert.equal(result.processed, 1);
  assert.equal(renewals, 1);
  assert.equal(completions, 1);
  assert.ok(events.some(event => event.type === "lease_renewed"));
});

test("worker refuses to report completion after lease renewal is rejected", async () => {
  const controller = new AbortController();
  const events = [];
  let completions = 0;
  let timerCallback;
  const client = {
    async heartbeat() { return true; },
    async claimTask() { return TASK; },
    async renewTaskLease() { throw Object.assign(new Error("lease lost"), { code: "LEASE_LOST" }); },
    async completeTask() { completions += 1; return true; }
  };
  const runtime = {
    async runTask() {
      await timerCallback();
      controller.abort();
      return { status: "verified" };
    }
  };
  const result = await runCloudShellWorker({
    client, runtime, deviceToken: TOKEN, signal: controller.signal,
    setIntervalImpl(callback) { timerCallback = callback; return 8; },
    clearIntervalImpl() {},
    onEvent(event) { events.push(event); }
  });
  assert.equal(result.processed, 0);
  assert.equal(completions, 0);
  assert.ok(events.some(event => event.type === "lease_lost"));
  assert.ok(events.some(event => event.type === "task_abandoned"));
});
