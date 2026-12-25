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

test("create/get/save use only the allowlisted task snapshot RPC operations", async () => {
  const { store, calls } = fixture();
  const leaseToken = "11111111-1111-4111-8111-111111111111";
  const task = createEngineeringTask({ taskId: "task-store-0001", objective: "Persist task.", requestedBy: "00000000-0000-4000-8000-000000000001", repository: "Astrion-AGI/astrion-core", baseRef: "main" });
  await store.create(task);
  await store.get(task.taskId);
  const next = transitionEngineeringTask(task, { to: "inspecting", actor: "worker", message: "Inspection started." });
  await store.save(next, 0, { workerId: "hosted-worker-01", leaseToken });
  assert.match(calls[0].url, /rpc\/evo_create_engineering_task$/);
  assert.match(calls[1].url, /rpc\/evo_get_engineering_task$/);
  assert.match(calls[2].url, /rpc\/evo_update_fenced_engineering_task$/);
  assert.equal(calls[2].options.method, "POST");
  assert.equal(calls[2].options.headers.apikey, "test-service-key");
  const payload = JSON.parse(calls[2].options.body);
  assert.equal(payload.p_worker, "hosted-worker-01");
  assert.equal(payload.p_lease_token, leaseToken);
  assert.equal(payload.p_expected_revision, 0);

  await store.save(next, 0, { ownerId: task.requestedBy });
  assert.match(calls[3].url, /rpc\/evo_update_owner_engineering_task$/);
  const ownerPayload = JSON.parse(calls[3].options.body);
  assert.equal(ownerPayload.p_owner, task.requestedBy);
});

test("claims, heartbeats and releases only validated durable task leases", async () => {
  const { store, calls } = fixture();
  await store.claimNext("hosted-worker-1");
  const token = "11111111-1111-4111-8111-111111111111";
  await store.heartbeat("task-store-0001", "hosted-worker-1", token);
  await store.release("task-store-0001", "hosted-worker-1", token);
  assert.match(calls[0].url, /rpc\/evo_claim_engineering_task$/);
  assert.match(calls[1].url, /rpc\/evo_heartbeat_engineering_task$/);
  assert.match(calls[2].url, /rpc\/evo_release_engineering_task$/);
  await assert.rejects(() => store.claimNext("../worker"), /worker identity/);
  await assert.rejects(() => store.heartbeat("../task", "hosted-worker-1", token), /task, worker identity and lease token/);
  await assert.rejects(() => store.heartbeat("task-store-0001", "hosted-worker-1"), /lease token/);
  await assert.rejects(() => store.release("task-store-0001", "../worker", token), /task, worker identity and lease token/);
  await assert.rejects(() => store.release("task-store-0001", "hosted-worker-1"), /lease token/);
});

test("rejects stale revisions, malformed task IDs and unsupported states", async () => {
  const { store } = fixture();
  await assert.rejects(() => store.get("../task"), /task ID/);
  const task = createEngineeringTask({ taskId: "task-store-0002", objective: "Persist task.", requestedBy: "00000000-0000-4000-8000-000000000001", repository: "Astrion-AGI/astrion-core", baseRef: "main" });
  await assert.rejects(() => store.save(task, 0, "hosted-worker-01"), /next exact revision/);
  const next = transitionEngineeringTask(task, { to: "inspecting", actor: "worker", message: "Inspect." });
  await assert.rejects(() => store.save(next, 0), /verified worker lease owner or matching task owner/);
  await assert.rejects(() => store.save(next, 0, { workerId: "../worker" }), /verified worker lease owner or matching task owner/);
  await assert.rejects(() => store.save(next, 0, { ownerId: "00000000-0000-4000-8000-000000000002" }), /verified worker lease owner or matching task owner/);
  await assert.rejects(() => store.create({ ...task, state: "executing" }), /new queued/);
});


const compatibleEvidence = {
  compatible: true,
  registry_available: true,
  required_versions: ["20261225153000", "20261225154000", "20261225155000", "20261225161000", "20261225170000", "20261225180000", "20261225181000"],
  applied_versions: ["20261225153000", "20261225154000", "20261225155000", "20261225161000", "20261225170000", "20261225180000", "20261225181000"],
  missing_versions: []
};

test("schema compatibility probe accepts only complete exact migration evidence", async () => {
  const calls = [];
  const store = new EngineeringTaskStore({
    supabaseUrl: "https://example.supabase.co",
    serviceKey: "test-service-key",
    fetchImpl: async (url, options) => {
      calls.push({ url: String(url), options });
      return new Response(JSON.stringify(compatibleEvidence), { status: 200 });
    }
  });
  assert.equal(await store.checkSchemaCompatibility(), true);
  assert.match(calls[0].url, /rpc\/evo_check_engineering_schema_compatibility$/);
  assert.deepEqual(JSON.parse(calls[0].options.body), {});
});

test("schema compatibility probe fails closed for missing registry, migrations and malformed evidence", async () => {
  const invalidEvidence = [
    { ...compatibleEvidence, registry_available: false },
    { ...compatibleEvidence, compatible: false },
    { ...compatibleEvidence, missing_versions: ["20261225161000"] },
    { ...compatibleEvidence, applied_versions: ["20261225153000"] },
    { ...compatibleEvidence, required_versions: ["unexpected"] },
    { ...compatibleEvidence, applied_versions: [null, ...compatibleEvidence.applied_versions] },
    null,
    []
  ];
  for (const evidence of invalidEvidence) {
    const store = new EngineeringTaskStore({
      supabaseUrl: "https://example.supabase.co",
      serviceKey: "test-service-key",
      fetchImpl: async () => new Response(JSON.stringify(evidence), { status: 200 })
    });
    await assert.rejects(store.checkSchemaCompatibility(), /compatibility/);
  }
});

test("schema compatibility probe fails closed when the RPC is missing or unavailable", async () => {
  for (const status of [404, 500]) {
    const store = new EngineeringTaskStore({
      supabaseUrl: "https://example.supabase.co",
      serviceKey: "test-service-key",
      fetchImpl: async () => new Response("{}", { status })
    });
    await assert.rejects(store.checkSchemaCompatibility(), new RegExp("HTTP " + status));
  }
});

test("store requeues a lifecycle-paused task only through the matching owner RPC", async () => {
  const owner = "00000000-0000-4000-8000-000000000001";
  let task = createEngineeringTask({
    taskId: "task-store-requeue-01",
    objective: "Resume a paused task through owner storage.",
    requestedBy: owner,
    repository: "Astrion-AGI/astrion-core",
    baseRef: "feat/astrion-racing-foundation",
    baseSha: "a".repeat(40)
  });
  task = transitionEngineeringTask(task, { to: "inspecting", actor: "evo-lifecycle", message: "Inspect.", at: "2026-12-25T12:00:01.000Z" });
  task = transitionEngineeringTask(task, { to: "planning", actor: "evo-lifecycle", message: "Plan.", at: "2026-12-25T12:00:02.000Z" });
  task = transitionEngineeringTask(task, {
    to: "blocked", actor: "evo-lifecycle", message: "Provider not confirmed.",
    at: "2026-12-25T12:00:03.000Z",
    evidence: { lifecyclePause: { reason: "free_provider_not_confirmed", requiresOwner: true, details: {} } }
  });
  const calls = [];
  const store = new EngineeringTaskStore({
    supabaseUrl: "https://example.supabase.co",
    serviceKey: "test-service-key",
    fetchImpl: async (url, options) => {
      const body = JSON.parse(options.body);
      calls.push({ url: String(url), body });
      if (String(url).endsWith("/evo_get_engineering_task")) {
        return new Response(JSON.stringify({ task_id: task.taskId, requested_by: owner, snapshot: task, revision: task.revision }), { status: 200 });
      }
      if (String(url).endsWith("/evo_update_owner_engineering_task")) {
        return new Response(JSON.stringify({ task_id: task.taskId, requested_by: owner, snapshot: body.p_snapshot, revision: body.p_snapshot.revision }), { status: 200 });
      }
      throw new Error("Unexpected storage RPC");
    }
  });
  const saved = await store.requeueBlocked(task.taskId, owner, "Verified free provider quota and restored source access.");
  assert.equal(saved.state, "planning");
  assert.equal(calls.length, 2);
  assert.match(calls[0].url, /evo_get_engineering_task$/);
  assert.match(calls[1].url, /evo_update_owner_engineering_task$/);
  assert.equal(calls[1].body.p_owner, owner);
  assert.equal(calls[1].body.p_expected_revision, task.revision);
  assert.equal(calls[1].body.p_snapshot.result.lifecyclePause.requiresOwner, false);
});
