import test from "node:test";
import assert from "node:assert/strict";
import { DualMissionSprintStore } from "./dual-mission-store.mjs";
import { createDualMissionSprint, claimRunnableTasks } from "./dual-mission-runtime.mjs";

const owner = "00000000-0000-4000-8000-000000000001";
function fixture() {
  const calls = [];
  const store = new DualMissionSprintStore({
    supabaseUrl: "https://example.supabase.co",
    serviceKey: "test-service-key",
    fetchImpl: async (url, options) => {
      calls.push({ url: String(url), options });
      return new Response(JSON.stringify({ ok: true, requested_by: owner, revision: 0, snapshot: { ownerId: owner } }), {
        status: 200, headers: { "content-type": "application/json" }
      });
    }
  });
  return { store, calls };
}
function initialSprint() {
  return createDualMissionSprint({
    sprintId: "dmp-store-sprint-001",
    ownerId: owner,
    founderMission: { missionId: "dmp-store-founder-001", tasks: [{ taskId: "dmp-store-founder-task", objective: "Deliver founder task." }] },
    agentImprovementMission: { missionId: "dmp-store-maintenance-001", tasks: [{ taskId: "dmp-store-agent-task", objective: "Improve agent.", agentRole: "FORGE" }] }
  });
}


test("DMP store supports Supabase secret API keys without an invalid Bearer header", async () => {
  let observed;
  const store = new DualMissionSprintStore({
    supabaseUrl: "https://example.supabase.co",
    serviceKey: "sb_secret_test-secret",
    fetchImpl: async (_url, options) => {
      observed = options.headers;
      return new Response(JSON.stringify({ ok: true }), {
        status: 200, headers: { "content-type": "application/json" }
      });
    }
  });
  await store.rpc("evo_get_dmp_sprint", { p_sprint_id: "dmp-store-sprint-001" });
  assert.equal(observed.apikey, "sb_secret_test-secret");
  assert.equal(Object.hasOwn(observed, "authorization"), false);
});

test("DMP store retains Bearer authorization for legacy service-role JWT keys", async () => {
  let observed;
  const store = new DualMissionSprintStore({
    supabaseUrl: "https://example.supabase.co",
    serviceKey: "legacy-service-role-jwt",
    fetchImpl: async (_url, options) => {
      observed = options.headers;
      return new Response(JSON.stringify({ ok: true }), {
        status: 200, headers: { "content-type": "application/json" }
      });
    }
  });
  await store.rpc("evo_get_dmp_sprint", { p_sprint_id: "dmp-store-sprint-001" });
  assert.equal(observed.authorization, "Bearer legacy-service-role-jwt");
});

test("DMP store schema preflight requires the real active-sprint RPC", async () => {
  const store = new DualMissionSprintStore({
    supabaseUrl: "https://example.supabase.co", serviceKey: "test-service-key",
    fetchImpl: async (url, options) => {
      assert.ok(String(url).endsWith("/rpc/evo_list_active_dmp_sprints"));
      assert.deepEqual(JSON.parse(options.body), { p_limit: 1 });
      return new Response("[]", { status: 200, headers: { "content-type": "application/json" } });
    }
  });
  assert.deepEqual(await store.probe(), { available: true, activeRowsObserved: 0 });
  const unavailable = new DualMissionSprintStore({
    supabaseUrl: "https://example.supabase.co", serviceKey: "test-service-key",
    fetchImpl: async () => new Response(JSON.stringify({ code: "PGRST202", message: "function not found" }), { status: 404 })
  });
  await assert.rejects(() => unavailable.probe(), /storage failed/);
});

test("DMP store accepts only HTTPS and a service credential", () => {
  assert.throws(() => new DualMissionSprintStore({ supabaseUrl: "http://example.supabase.co", serviceKey: "x" }), /HTTPS/);
  assert.throws(() => new DualMissionSprintStore({ supabaseUrl: "https://example.supabase.co", serviceKey: "" }), /credential/);
});

test("create/get/save use only allowlisted owner-scoped RPCs and refuse redirects", async () => {
  const { store, calls } = fixture();
  const sprint = initialSprint();
  await store.create(sprint);
  await store.get(sprint.sprintId, owner);
  const claimed = claimRunnableTasks(sprint, { workerId: "store-worker", now: Date.now() });
  await store.save(claimed.sprint, 0, owner);
  assert.match(calls[0].url, /rpc\/evo_create_dmp_sprint$/);
  assert.match(calls[1].url, /rpc\/evo_get_dmp_sprint$/);
  assert.match(calls[2].url, /rpc\/evo_update_dmp_sprint$/);
  assert.equal(calls[2].options.headers.apikey, "test-service-key");
  assert.ok(calls.every(call => call.options.redirect === "error"), "all credential-bearing RPC requests must reject redirects");
});

test("a redirect failure is terminal and cannot trigger a second request", async () => {
  let calls = 0;
  const store = new DualMissionSprintStore({
    supabaseUrl: "https://example.supabase.co",
    serviceKey: "test-service-key",
    fetchImpl: async (_url, options) => {
      calls += 1;
      assert.equal(options.redirect, "error");
      throw new TypeError("redirect mode is set to error");
    }
  });
  await assert.rejects(
    () => store.rpc("evo_get_dmp_sprint", { p_sprint_id: "dmp-store-sprint-001" }),
    /redirect mode is set to error/
  );
  assert.equal(calls, 1, "redirect rejection must not retry or forward credentials elsewhere");
});

test("rejects invalid owner identity, stale revisions and cross-owner reads", async () => {
  const { store } = fixture();
  const sprint = initialSprint();
  await assert.rejects(() => store.create({ ...sprint, ownerId: "not-a-uuid" }), /owner-bound/);
  await assert.rejects(() => store.get(sprint.sprintId, "00000000-0000-4000-8000-000000000002"), /not found for this owner/);
  await assert.rejects(() => store.save(sprint, 0, owner), /next exact revision/);
});

test("rejects unsafe RPC names before making a network request", async () => {
  const { store, calls } = fixture();
  await assert.rejects(() => store.rpc("evo_delete_dmp_sprint", {}), /Unsupported/);
  assert.equal(calls.length, 0);
});

test("preserves Postgres serialization conflict codes for bounded worker retries", async () => {
  const store = new DualMissionSprintStore({
    supabaseUrl: "https://example.supabase.co",
    serviceKey: "test-service-key",
    fetchImpl: async () => new Response(JSON.stringify({ code: "40001", message: "DMP sprint revision conflict" }), {
      status: 400, headers: { "content-type": "application/json" }
    })
  });
  await assert.rejects(
    () => store.rpc("evo_update_dmp_sprint", { p_sprint_id: "dmp-store-sprint-001" }),
    error => error.statusCode === 400 && error.databaseCode === "40001" && /40001/.test(error.message)
  );
});

test("lists only owner-bound active sprint rows through the allowlisted recovery RPC", async () => {
  let requested;
  const store = new DualMissionSprintStore({
    supabaseUrl: "https://example.supabase.co",
    serviceKey: "test-service-key",
    fetchImpl: async (url, options) => {
      requested = { url: String(url), body: JSON.parse(options.body) };
      return new Response(JSON.stringify([
        { requested_by: owner, snapshot: { sprintId: "dmp-store-sprint-001", ownerId: owner } },
        { requested_by: "00000000-0000-4000-8000-000000000002", snapshot: { sprintId: "dmp-store-sprint-002", ownerId: owner } },
        { requested_by: owner, snapshot: { sprintId: "dmp-store-sprint-003", ownerId: owner } }
      ]), { status: 200, headers: { "content-type": "application/json" } });
    }
  });
  const rows = await store.listActive(5);
  assert.match(requested.url, /rpc\/evo_list_active_dmp_sprints$/);
  assert.deepEqual(requested.body, { p_limit: 5 });
  assert.deepEqual(rows.map(row => row.snapshot.sprintId), ["dmp-store-sprint-001", "dmp-store-sprint-003"]);
  await assert.rejects(() => store.listActive(0), /between 1 and 50/);
});
