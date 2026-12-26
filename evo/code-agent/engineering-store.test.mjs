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

test("create/get/save and approved apply use only the four allowlisted RPC operations", async () => {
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

  const owner = "00000000-0000-4000-8000-000000000001";
  const hash = "a".repeat(64);
  const approvedTask = {
    schemaVersion: 1, taskId: "task-store-0003", requestedBy: owner, state: "executing", revision: 2,
    proposalHash: hash, proposal: { objective: "Apply exact proposal", files: [{ path: "evo/example.mjs", operation: "create", content: "export const ok = true;" }] },
    approvals: [], executionBaseSha: "b".repeat(40), executionBranch: "evo/task-task-store-0003"
  };
  const grant = {
    taskId: approvedTask.taskId, taskHash: hash, approvedBy: owner,
    baseSha: approvedTask.executionBaseSha, branch: approvedTask.executionBranch,
    expiresAt: Date.now() + 60_000, nonce: "c".repeat(32)
  };
  await store.enqueueApprovedApply(approvedTask, 0, grant);
  assert.ok(calls[3].url.endsWith("/rpc/evo_enqueue_approved_engineering_apply"));
  assert.equal(calls[3].options.method, "POST");
  assert.equal(JSON.parse(calls[3].options.body).p_grant.nonce, grant.nonce);
});

test("rejects stale revisions, malformed task IDs and unsupported states", async () => {
  const { store } = fixture();
  await assert.rejects(() => store.get("../task"), /task ID/);
  const task = createEngineeringTask({ taskId: "task-store-0002", objective: "Persist task.", requestedBy: "00000000-0000-4000-8000-000000000001", repository: "Astrion-AGI/astrion-core", baseRef: "main" });
  await assert.rejects(() => store.save(task, 0), /next exact revision/);
  await assert.rejects(() => store.create({ ...task, state: "executing" }), /new queued/);
});
