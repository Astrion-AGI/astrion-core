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
      const payload = String(url).endsWith("/evo_get_engineering_task_lease_history")
        ? { complete: true, events: [] } : { ok: true };
      return new Response(JSON.stringify(payload), { status: 200, headers: { "content-type": "application/json" } });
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
  assert.match(calls[0].url, /rpc\/evo_create_engineering_task$/);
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

test("per-claim fencing APIs require opaque tokens and call only fenced RPCs", async () => {
  const { store, calls } = fixture();
  const task = createEngineeringTask({ taskId: "task-lease-0001", objective: "Fence stale workers.", requestedBy: "00000000-0000-4000-8000-000000000001", repository: "Astrion-AGI/astrion-core", baseRef: "main" });
  const token = "123e4567-e89b-42d3-a456-426614174000";
  await store.claimNext("evo-worker-01");
  await store.heartbeat(task.taskId, "evo-worker-01", token);
  await store.release(task.taskId, "evo-worker-01", token);
  const next = transitionEngineeringTask(task, { to: "inspecting", actor: "worker", message: "Fenced update." });
  await store.saveFenced(next, 0, { workerId: "evo-worker-01", leaseToken: token });
  assert.match(calls[0].url, /evo_claim_engineering_task$/);
  assert.deepEqual(JSON.parse(calls[1].options.body), { p_task_id: task.taskId, p_worker: "evo-worker-01", p_lease_token: token });
  assert.match(calls[2].url, /evo_release_engineering_task$/);
  assert.match(calls[3].url, /evo_update_fenced_engineering_task$/);
  await assert.rejects(() => store.heartbeat(task.taskId, "evo-worker-01", "bad"), /fresh per-claim/);
});

test("hosted worker saves require the exact per-claim token and preflight is read-only", async () => {
  const { store, calls } = fixture();
  const task = createEngineeringTask({ taskId: "task-lease-0002", objective: "Persist only while leased.", requestedBy: "00000000-0000-4000-8000-000000000001", repository: "Astrion-AGI/astrion-core", baseRef: "main" });
  const next = transitionEngineeringTask(task, { to: "inspecting", actor: "worker", message: "Fenced update." });
  const token = "123e4567-e89b-42d3-a456-426614174000";
  await store.save(next, 0, { workerId: "evo-worker-01", leaseToken: token });
  assert.match(calls[0].url, /evo_update_fenced_engineering_task$/);
  assert.equal(JSON.parse(calls[0].options.body).p_lease_token, token);
  await store.probeFencedRuntime();
  assert.match(calls[1].url, /evo_engineering_runtime_ready$/);
  assert.deepEqual(JSON.parse(calls[1].options.body), {});
});

test("retrieves append-only lease history only through the service-role RPC", async () => {
  const { store, calls } = fixture();
  await store.getLeaseHistory("task-history-0001");
  assert.match(calls[0].url, /evo_get_engineering_task_lease_history$/);
  assert.deepEqual(JSON.parse(calls[0].options.body), { p_task_id: "task-history-0001" });
  await assert.rejects(() => store.getLeaseHistory("../unsafe"), /task ID/);
});

test("partial worker lease context cannot fall back to the unfenced task update RPC", async () => {
  const { store, calls } = fixture();
  const task = createEngineeringTask({ taskId: "task-lease-0003", objective: "Reject partial lease context.", requestedBy: "00000000-0000-4000-8000-000000000001", repository: "Astrion-AGI/astrion-core", baseRef: "main" });
  const next = transitionEngineeringTask(task, { to: "inspecting", actor: "worker", message: "Fenced update." });
  await assert.rejects(() => store.save(next, 0, { workerId: "evo-worker-01" }), /fresh per-claim lease token/);
  assert.equal(calls.length, 0);
});
