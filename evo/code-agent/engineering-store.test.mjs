import test from "node:test";
import assert from "node:assert/strict";
import { EngineeringTaskStore } from "./engineering-store.mjs";
import { createEngineeringTask, transitionEngineeringTask } from "./engineering-orchestrator.mjs";

function fixture() {
  const calls = [];
  const store = new EngineeringTaskStore({
    supabaseUrl: "https://example.supabase.co",
    serviceKey: "test-service-key",
    fetchImpl: async (url, options) => {
      calls.push({ url: String(url), options });
      return new Response(JSON.stringify({ ok: true }), { status: 200, headers: { "content-type": "application/json" } });
    }
  });
  return { store, calls };
}

test("task store accepts only HTTPS Supabase origins and a server credential", () => {
  assert.throws(() => new EngineeringTaskStore({ supabaseUrl: "http://example.supabase.co", serviceKey: "x" }), /HTTPS/);
  assert.throws(() => new EngineeringTaskStore({ supabaseUrl: "https://example.supabase.co", serviceKey: "" }), /credential/);
});

test("create/get/save use only the three allowlisted RPC operations", async () => {
  const { store, calls } = fixture();
  const task = createEngineeringTask({ taskId: "task-store-0001", objective: "Persist task.", requestedBy: "00000000-0000-4000-8000-000000000001", repository: "Astrion-AGI/astrion-core", baseRef: "main" });
  await store.create(task);
  await store.get(task.taskId);
  const next = transitionEngineeringTask(task, { to: "inspecting", actor: "worker", message: "Inspection started." });
  await store.save(next, 0);
  assert.equal(calls[0].url.endsWith("/rpc/evo_list_engineering_tasks"), true);
  assert.match(calls[1].url, /rpc\/evo_get_engineering_task$/);
  assert.match(calls[2].url, /rpc\/evo_update_engineering_task$/);
  assert.equal(calls[2].options.method, "POST");
  assert.equal(calls[2].options.headers.apikey, "test-service-key");
});

test("rejects stale revisions, malformed task IDs and unsupported states", async () => {
  const { store } = fixture();
  await assert.rejects(() => store.get("../task"), /task ID/);
  const task = createEngineeringTask({ taskId: "task-store-0002", objective: "Persist task.", requestedBy: "00000000-0000-4000-8000-000000000001", repository: "Astrion-AGI/astrion-core", baseRef: "main" });
  await assert.rejects(() => store.save(task, 0), /next exact revision/);
  await assert.rejects(() => store.create({ ...task, state: "executing" }), /new queued/);
});

test("lists only bounded owner-scoped task history through the allowlisted RPC", async () => {
  const calls = [];
  const store = new EngineeringTaskStore({
    supabaseUrl: "https://example.supabase.co", serviceKey: "test-service-key",
    fetchImpl: async (url, options) => {
      calls.push({ url: String(url), options });
      return new Response(JSON.stringify([{ task_id: "task-store-0001", state: "queued" }]), { status: 200, headers: { "content-type": "application/json" } });
    }
  });
  const ownerId = "00000000-0000-4000-8000-000000000001";
  const result = await store.listForOwner(ownerId, 20);
  assert.equal(result[0].task_id, "task-store-0001");
  assert.equal(calls[0].url.endsWith("/rpc/evo_list_engineering_tasks"), true);
  assert.deepEqual(JSON.parse(calls[0].options.body), { p_owner_id: ownerId, p_limit: 20 });
  await assert.rejects(() => store.listForOwner("../owner"), /authenticated owner ID/);
  await assert.rejects(() => store.listForOwner(ownerId, 51), /between 1 and 50/);
});
