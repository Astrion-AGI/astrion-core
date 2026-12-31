import test from "node:test";
import assert from "node:assert/strict";
import { createCloudShellBridgeClient, runCloudShellWorker } from "./bridge-client.mjs";

const TOKEN = "a".repeat(64);
const TASK = { id: "11111111-1111-4111-8111-111111111111", task_id: "inspect", lease_token: "22222222-2222-4222-8222-222222222222" };

test("pairing accepts only a bounded one-time code and uses only the public project key", async () => {
  const calls = [];
  const client = createCloudShellBridgeClient({
    supabaseUrl: "https://example.supabase.co", anonKey: "public-key",
    fetchImpl: async (url, options) => {
      calls.push({ url, options });
      return new Response(JSON.stringify({ device_id: TASK.id, device_token: TOKEN }), { status: 200 });
    }
  });
  await assert.rejects(client.pairDevice("short"), /48-character/);
  const paired = await client.pairDevice("b".repeat(48));
  assert.equal(paired.device_token, TOKEN);
  assert.match(calls[0].url, /evo_cloud_shell_pair_device$/);
  assert.equal(calls[0].options.headers.authorization, "Bearer public-key");
  assert.equal(calls[0].options.headers.apikey, "public-key");
});

test("client refuses unknown task identifiers returned by the bridge", async () => {
  const client = createCloudShellBridgeClient({
    supabaseUrl: "https://example.supabase.co", anonKey: "public-key",
    fetchImpl: async () => new Response(JSON.stringify({ ...TASK, task_id: "bash" }), { status: 200 })
  });
  await assert.rejects(client.claimTask(TOKEN), /unsupported task envelope/);
});

test("client rejects a lost lease instead of reporting false completion", async () => {
  const client = createCloudShellBridgeClient({
    supabaseUrl: "https://example.supabase.co", anonKey: "public-key",
    fetchImpl: async () => new Response("false", { status: 200 })
  });
  await assert.rejects(client.completeTask(TOKEN, TASK, { status: "completed" }), /lease was lost/);
});

test("worker executes only claimed fixed task IDs and reports against the same lease", async () => {
  const events = [], completed = [];
  let claims = 0;
  const controller = new AbortController();
  const client = {
    async heartbeat() { return true; },
    async claimTask() { claims += 1; if (claims === 1) return TASK; controller.abort(); return null; },
    async completeTask(token, task, result, error) { completed.push({ token, task, result, error }); return true; }
  };
  const runtime = { async runTask(id) { assert.equal(id, "inspect"); return { taskId: id, status: "completed" }; } };
  const result = await runCloudShellWorker({
    client, runtime, deviceToken: TOKEN, signal: controller.signal,
    sleep: async () => {}, onEvent: event => events.push(event)
  });
  assert.equal(result.status, "stopped");
  assert.equal(completed.length, 1);
  assert.equal(completed[0].task.id, TASK.id);
  assert.equal(completed[0].result.status, "completed");
  assert.equal(completed[0].error, null);
  assert.ok(events.some(event => event.type === "claimed"));
  assert.ok(events.some(event => event.type === "completed"));
});

test("worker never invokes the runtime for an unsupported task envelope", async () => {
  const controller = new AbortController();
  let executed = false;
  const client = {
    async heartbeat() {},
    async claimTask() { controller.abort(); return { ...TASK, task_id: "rm -rf /" }; },
    async completeTask() {}
  };
  const runtime = { async runTask() { executed = true; } };
  await runCloudShellWorker({ client, runtime, deviceToken: TOKEN, signal: controller.signal, sleep: async () => {} });
  assert.equal(executed, false);
});


test("worker dispatches the owner-approved fixed full replica transfer task", async () => {
  const controller = new AbortController();
  let executed = false;
  const task = { ...TASK, task_id: "full_replica_transfer" };
  const client = {
    async heartbeat() {},
    async claimTask() { controller.abort(); return task; },
    async completeTask(token, claimed, result) {
      assert.equal(claimed.task_id, "full_replica_transfer");
      assert.equal(result.status, "verified");
    }
  };
  const runtime = { async runTask(id) { executed = true; assert.equal(id, "full_replica_transfer"); return { status: "verified" }; } };
  await runCloudShellWorker({ client, runtime, deviceToken: TOKEN, signal: controller.signal, sleep: async () => {} });
  assert.equal(executed, true);
});

test("client accepts the exact pinned Twitch VOD task identifier", async () => {
  const client = createCloudShellBridgeClient({
    supabaseUrl: "https://example.supabase.co", anonKey: "public-key",
    fetchImpl: async () => new Response(JSON.stringify({
      ...TASK, task_id: "twitch_vod_research_2973127974"
    }), { status: 200 })
  });
  const task = await client.claimTask(TOKEN);
  assert.equal(task.task_id, "twitch_vod_research_2973127974");
});


test("client accepts only the exact pinned YouTube video task identifier", async () => {
  const client = createCloudShellBridgeClient({
    supabaseUrl: "https://example.supabase.co", anonKey: "public-key",
    fetchImpl: async () => new Response(JSON.stringify({
      ...TASK, task_id: "youtube_video_research_ZieW_OSkuiQ"
    }), { status: 200 })
  });
  const task = await client.claimTask(TOKEN);
  assert.equal(task.task_id, "youtube_video_research_ZieW_OSkuiQ");
});
