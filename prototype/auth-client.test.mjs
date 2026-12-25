import { test } from "node:test";
import assert from "node:assert/strict";
import { createAuthClient } from "./auth-client.mjs";

function mockFetch(routes, calls) {
  return async (url, options = {}) => {
    calls.push({ url, options });
    const route = routes.find(([suffix, method]) => url.endsWith(suffix) && (method ?? "GET") === (options.method ?? "GET"));
    if (!route) return new Response(JSON.stringify({ message: "not found" }), { status: 404 });
    const result = route[2];
    return new Response(JSON.stringify(typeof result === "function" ? result(options) : result), {
      status: route[3] ?? 200, headers: { "Content-Type": "application/json" },
    });
  };
}

test("requires HTTPS and a public key", () => {
  assert.throws(() => createAuthClient({ supabaseUrl: "http://localhost", anonKey: "x" }), /HTTPS/);
  assert.throws(() => createAuthClient({ supabaseUrl: "https://example.supabase.co", anonKey: "" }), /anon key/);
});

test("signup does not pretend email-confirmation-only signup is an active session", async () => {
  const calls = [];
  const client = createAuthClient({
    supabaseUrl: "https://example.supabase.co", anonKey: "public-key",
    fetchImpl: mockFetch([["/auth/v1/signup", "POST", { user: { id: "u1" }, session: null }]], calls),
  });
  const result = await client.signUp("founder@example.com", "long-password");
  assert.equal(result.needsEmailConfirmation, true);
  assert.equal(client.hasSession(), false);
  assert.equal(calls[0].options.headers.apikey, "public-key");
  assert.equal("Authorization" in calls[0].options.headers, false);
});

test("sign-in keeps access token in memory and uses it for tenant API calls", async () => {
  const calls = [];
  const client = createAuthClient({
    supabaseUrl: "https://example.supabase.co", anonKey: "public-key",
    fetchImpl: mockFetch([
      ["/auth/v1/token?grant_type=password", "POST", { access_token: "access-secret", user: { id: "u1" } }],
      ["/rest/v1/rpc/create_tenant", "POST", { tenant_id: "t1" }],
      ["/rest/v1/memberships?select=tenant_id,role,created_at,tenants(name)&order=created_at.asc", "GET", []],
      ["/functions/v1/api/enquiries?tenant_id=t1", "GET", { data: [] }],
      ["/auth/v1/logout", "POST", {}],
    ], calls),
  });
  await client.signIn("founder@example.com", "password");
  assert.equal(client.hasSession(), true);
  await client.createTenant("ASTRION Demo", "en");
  await client.listMemberships();
  await client.listEnquiries("t1");
  assert.ok(calls.slice(1, 4).every(x => x.options.headers.Authorization === "Bearer access-secret"));
  assert.equal(calls.some(x => JSON.stringify(x.options).includes("service_role")), false);
  await client.signOut();
  assert.equal(client.hasSession(), false);
});

test("does not permit tenant operations without a session", async () => {
  const client = createAuthClient({ supabaseUrl: "https://example.supabase.co", anonKey: "public-key", fetchImpl: async () => { throw new Error("unexpected network"); } });
  await assert.rejects(client.createTenant("ASTRION"), /Sign in/);
  await assert.rejects(client.listMemberships(), /Sign in/);
  await assert.rejects(client.listEnquiries("t1"), /Sign in/);
});

test("surfaces safe provider errors without leaking response payloads", async () => {
  const client = createAuthClient({
    supabaseUrl: "https://example.supabase.co", anonKey: "public-key",
    fetchImpl: async () => new Response(JSON.stringify({ msg: "Invalid login credentials", internal: "private" }), { status: 400 }),
  });
  await assert.rejects(client.signIn("x@example.com", "bad"), /Invalid login credentials/);
});

test("sends enquiry updates only with the signed-in user's bearer token", async () => {
  const calls = [];
  const client = createAuthClient({
    supabaseUrl: "https://example.supabase.co", anonKey: "public-key",
    fetchImpl: mockFetch([
      ["/auth/v1/token?grant_type=password", "POST", { access_token: "access-secret", user: { id: "u1" } }],
      ["/functions/v1/api/enquiries/e1", "PATCH", { data: { id: "e1", status: "qualified" } }],
    ], calls),
  });
  await client.signIn("founder@example.com", "password");
  const result = await client.updateEnquiry("e1", { status: "qualified", follow_up_at: null });
  assert.equal(result.id, "e1");
  assert.equal(calls[1].options.method, "PATCH");
  assert.equal(calls[1].options.headers.Authorization, "Bearer access-secret");
});

test("refreshes an expiring access token before protected requests", async () => {
  const calls = [];
  const expiredToken = `header.${btoa(JSON.stringify({ exp: 1 })).replace(/=/g, "")}.signature`;
  const client = createAuthClient({
    supabaseUrl: "https://example.supabase.co", anonKey: "public-key",
    fetchImpl: mockFetch([
      ["/auth/v1/token?grant_type=password", "POST", { access_token: expiredToken, refresh_token: "refresh-secret", user: { id: "u1" } }],
      ["/auth/v1/token?grant_type=refresh_token", "POST", { access_token: "fresh-access", refresh_token: "fresh-refresh", user: { id: "u1" } }],
      ["/rest/v1/memberships?select=tenant_id,role,created_at,tenants(name)&order=created_at.asc", "GET", []],
    ], calls),
  });
  await client.signIn("founder@example.com", "password");
  await client.listMemberships();
  assert.equal(calls[1].options.body, JSON.stringify({ refresh_token: "refresh-secret" }));
  assert.equal(calls[2].options.headers.Authorization, "Bearer fresh-access");
});

test("clears the session when refresh token is rejected", async () => {
  const calls = [];
  const expiredToken = `header.${btoa(JSON.stringify({ exp: 1 })).replace(/=/g, "")}.signature`;
  const client = createAuthClient({
    supabaseUrl: "https://example.supabase.co", anonKey: "public-key",
    fetchImpl: async (url, options = {}) => {
      calls.push({ url, options });
      if (url.endsWith("/auth/v1/token?grant_type=password")) {
        return new Response(JSON.stringify({ access_token: expiredToken, refresh_token: "bad-refresh", user: { id: "u1" } }), { status: 200 });
      }
      return new Response(JSON.stringify({ error_description: "invalid refresh token" }), { status: 400 });
    },
  });
  await client.signIn("founder@example.com", "password");
  await assert.rejects(client.listMemberships(), /session expired/i);
  assert.equal(client.hasSession(), false);
});

test("coalesces concurrent refreshes so token rotation happens only once", async () => {
  const calls = [];
  const expiredToken = `header.${btoa(JSON.stringify({ exp: 1 })).replace(/=/g, "")}.signature`;
  let releaseRefresh;
  const refreshGate = new Promise(resolve => { releaseRefresh = resolve; });
  const client = createAuthClient({
    supabaseUrl: "https://example.supabase.co", anonKey: "public-key",
    fetchImpl: async (url, options = {}) => {
      calls.push({ url, options });
      if (url.endsWith("/auth/v1/token?grant_type=password")) {
        return new Response(JSON.stringify({ access_token: expiredToken, refresh_token: "refresh-once", user: { id: "u1" } }), { status: 200 });
      }
      if (url.endsWith("/auth/v1/token?grant_type=refresh_token")) {
        await refreshGate;
        return new Response(JSON.stringify({ access_token: "fresh-access", refresh_token: "rotated-refresh", user: { id: "u1" } }), { status: 200 });
      }
      if (url.includes("/rest/v1/memberships")) {
        return new Response("[]", { status: 200 });
      }
      return new Response(JSON.stringify({ message: "not found" }), { status: 404 });
    },
  });
  await client.signIn("founder@example.com", "password");
  const first = client.listMemberships();
  const second = client.listMemberships();
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(calls.filter(x => x.url.endsWith("/auth/v1/token?grant_type=refresh_token")).length, 1);
  releaseRefresh();
  await Promise.all([first, second]);
  assert.equal(calls.filter(x => x.url.endsWith("/auth/v1/token?grant_type=refresh_token")).length, 1);
  assert.ok(calls.filter(x => x.url.includes("/rest/v1/memberships")).every(x => x.options.headers.Authorization === "Bearer fresh-access"));
});

test("uses authenticated API methods for E.V.O. shared records", async () => {
  const calls = [];
  const client = createAuthClient({
    supabaseUrl: "https://example.supabase.co", anonKey: "public-key",
    fetchImpl: mockFetch([
      ["/auth/v1/token?grant_type=password", "POST", { access_token: "access-secret", user: { id: "u1" } }],
      ["/functions/v1/api/evo-records?tenant_id=t1", "GET", { data: [{ id: "r1" }] }],
      ["/functions/v1/api/evo-records", "POST", { data: { id: "r2" } }, 201],
      ["/functions/v1/api/evo-records/r2", "PATCH", { data: { id: "r2", title: "Updated" } }],
      ["/functions/v1/api/evo-records/r2", "DELETE", { deleted: true, id: "r2" }],
    ], calls),
  });
  await client.signIn("founder@example.com", "password");
  assert.equal((await client.listEvoRecords("t1"))[0].id, "r1");
  assert.equal((await client.createEvoRecord({ tenant_id: "t1", record_type: "memory", title: "Test" })).id, "r2");
  assert.equal((await client.updateEvoRecord("r2", { title: "Updated" })).title, "Updated");
  assert.equal((await client.deleteEvoRecord("r2")).deleted, true);
  assert.ok(calls.slice(1).every(x => x.options.headers.Authorization === "Bearer access-secret"));
  assert.equal(calls[2].options.method, "POST");
  assert.equal(calls[3].options.method, "PATCH");
  assert.equal(calls[4].options.method, "DELETE");
});

test("does not allow E.V.O. requests without a signed-in session", async () => {
  const client = createAuthClient({ supabaseUrl: "https://example.supabase.co", anonKey: "public-key", fetchImpl: async () => { throw new Error("unexpected network"); } });
  await assert.rejects(client.listEvoRecords("t1"), /Sign in/);
  await assert.rejects(client.createEvoRecord({}), /Sign in/);
  await assert.rejects(client.updateEvoRecord("r1", {}), /Sign in/);
  await assert.rejects(client.deleteEvoRecord("r1"), /Sign in/);
});


test("runs only the authenticated synthetic Gemini diagnostic endpoint", async () => {
  const calls = [];
  const client = createAuthClient({
    supabaseUrl: "https://example.supabase.co", anonKey: "public-key",
    fetchImpl: mockFetch([
      ["/auth/v1/token?grant_type=password", "POST", { access_token: "access-secret", user: { id: "u1" } }],
      ["/functions/v1/api/evo/synthetic-test", "POST", { status: "ok", synthetic_only: true }],
    ], calls),
  });
  await client.signIn("founder@example.com", "password");
  const result = await client.runGeminiSyntheticTest("tenant-1");
  assert.equal(result.synthetic_only, true);
  assert.equal(calls[1].options.headers.Authorization, "Bearer access-secret");
  assert.deepEqual(JSON.parse(calls[1].options.body), { tenant_id: "tenant-1", confirm_free_test: true });
});

test("does not allow synthetic Gemini diagnostics without authentication", async () => {
  const client = createAuthClient({ supabaseUrl: "https://example.supabase.co", anonKey: "public-key", fetchImpl: async () => { throw new Error("unexpected network"); } });
  await assert.rejects(client.runGeminiSyntheticTest("tenant-1"), /Sign in/);
});


test("queues authenticated E.V.O. code generation and repair commands", async () => {
  const calls = [];
  let queued = 0;
  const client = createAuthClient({
    supabaseUrl: "https://example.supabase.co", anonKey: "public-key",
    fetchImpl: mockFetch([
      ["/auth/v1/token?grant_type=password", "POST", { access_token: "owner-token", user: { id: "owner-1" } }],
      ["/rest/v1/rpc/evo_enqueue_workspace_command", "POST", () => (++queued === 1 ? "00000000-0000-4000-8000-000000000123" : "00000000-0000-4000-8000-000000000456")],
      ["/rest/v1/rpc/evo_get_workspace_command", "POST", { id: "00000000-0000-4000-8000-000000000123", command: "code_generate", status: "completed" }],
    ], calls),
  });
  await client.signIn("owner@example.com", "password");
  assert.equal(await client.enqueueWorkspaceCommand("code_generate", { goal: "Add a test", files: [] }), "00000000-0000-4000-8000-000000000123");
  assert.equal(await client.enqueueWorkspaceCommand("code_repair", { goal: "Repair test", attempt: 1 }), "00000000-0000-4000-8000-000000000456");
  assert.equal((await client.getWorkspaceCommand("00000000-0000-4000-8000-000000000123")).command, "code_generate");
  assert.ok(calls.slice(1).every(call => call.options.headers.Authorization === "Bearer owner-token"));
  assert.deepEqual(JSON.parse(calls[1].options.body), { p_command: "code_generate", p_payload: { goal: "Add a test", files: [] } });
  await assert.rejects(client.enqueueWorkspaceCommand("arbitrary_shell", {}), /Unsupported/);
});

test("queues authenticated persistent engineering tasks and Codespaces lifecycle commands", async () => {
  const calls = [];
  const queuedIds = Array.from({ length: 10 }, (_, i) => "00000000-0000-4000-8000-" + String(i + 500).padStart(12, "0"));
  let nextQueuedId = 0;
  const client = createAuthClient({
    supabaseUrl: "https://example.supabase.co", anonKey: "public-key",
    fetchImpl: mockFetch([
      ["/auth/v1/token?grant_type=password", "POST", { access_token: "owner-token", user: { id: "owner-1" } }],
      ["/rest/v1/rpc/evo_enqueue_workspace_command", "POST", () => queuedIds[nextQueuedId++]]
    ], calls),
  });
  await client.signIn("owner@example.com", "password");
  const commands = [
    ["engineering_task_create", { taskId: "task-test-0001", objective: "Test persistence", repository: "Astrion-AGI/astrion-core", baseRef: "main" }],
    ["engineering_task_get", { taskId: "task-test-0001" }],
    ["engineering_task_read", { taskId: "task-test-0001", paths: ["evo/index.html"] }],
    ["engineering_task_transition", { taskId: "task-test-0001", to: "planning", message: "Plan." }],
    ["engineering_task_attach", { taskId: "task-test-0001", plan: [], proposal: {} }],
    ["engineering_task_approve", { taskId: "task-test-0001", taskHash: "a".repeat(64) }],
    ["codespaces_status", {}],
    ["codespaces_start", {}],
    ["codespaces_stop", {}],
    ["codespaces_restart", {}]
  ];
  for (let i = 0; i < commands.length; i++) {
    assert.equal(await client.enqueueWorkspaceCommand(commands[i][0], commands[i][1]), queuedIds[i]);
  }
  assert.ok(calls.slice(1).every(call => call.options.headers.Authorization === "Bearer owner-token"));
  assert.deepEqual(JSON.parse(calls[1].options.body), { p_command: "engineering_task_create", p_payload: commands[0][1] });
  assert.deepEqual(JSON.parse(calls[7].options.body), { p_command: "codespaces_status", p_payload: {} });
  await assert.rejects(client.enqueueWorkspaceCommand("workspace_shell", {}), /Unsupported/);
  await assert.rejects(client.enqueueWorkspaceCommand("workspace_apply", {}), /Unsupported/);
  await assert.rejects(client.enqueueWorkspaceCommand("workspace_test", {}), /Unsupported/);
});


test("sends a signed-in owner command ID to the hosted wake endpoint", async () => {
  const calls = [];
  const client = createAuthClient({
    supabaseUrl: "https://example.supabase.co", anonKey: "public-key",
    fetchImpl: mockFetch([
      ["/auth/v1/token?grant_type=password", "POST", { access_token: "access-secret", user: { id: "u1" } }],
      ["/functions/v1/api/evo/wake-hosted-worker", "POST", { status: "queued", wake: "dispatched" }, 202],
    ], calls),
  });
  await client.signIn("founder@example.com", "password");
  await client.wakeHostedWorker("6c5f9a24-8e6c-4d39-8db6-7a2c91e5c04f");
  assert.equal(calls[1].options.headers.Authorization, "Bearer access-secret");
});


test("lists only the authenticated owner's bounded E.V.O. engineering task feed", async () => {
  const calls = [];
  const client = createAuthClient({
    supabaseUrl: "https://example.supabase.co", anonKey: "public-key",
    fetchImpl: mockFetch([
      ["/auth/v1/token?grant_type=password", "POST", { access_token: "owner-token", user: { id: "owner-1" } }],
      ["/rest/v1/rpc/evo_list_owner_engineering_tasks", "POST", [{ taskId: "task-feed-0001", state: "blocked" }]],
    ], calls),
  });
  await client.signIn("owner@example.com", "password");
  const result = await client.listOwnerEngineeringTasks(12);
  assert.equal(result[0].taskId, "task-feed-0001");
  assert.equal(calls[1].options.headers.Authorization, "Bearer owner-token");
  assert.deepEqual(JSON.parse(calls[1].options.body), { p_limit: 12 });
  await assert.rejects(client.listOwnerEngineeringTasks(0), /between 1 and 50/);
  await assert.rejects(client.listOwnerEngineeringTasks(51), /between 1 and 50/);
});

test("does not allow the owner engineering task feed without authentication", async () => {
  const client = createAuthClient({ supabaseUrl: "https://example.supabase.co", anonKey: "public-key", fetchImpl: async () => { throw new Error("unexpected network"); } });
  await assert.rejects(client.listOwnerEngineeringTasks(), /Sign in/);
});
