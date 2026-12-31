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

test("runs four-provider synthetic drafting only through the authenticated API", async () => {
  const calls = [];
  const client = createAuthClient({
    supabaseUrl: "https://example.supabase.co", anonKey: "public-key",
    fetchImpl: mockFetch([
      ["/auth/v1/token?grant_type=password", "POST", { access_token: "access-secret", user: { id: "u1" } }],
      ["/functions/v1/api/evo/synthetic-draft", "POST", { status: "completed", draft: "Synthetic draft", providerCount: 4, sent: false }],
    ], calls),
  });
  await client.signIn("founder@example.com", "password");
  const result = await client.generateFourProviderSyntheticDraft("tenant-1", "enquiry-1");
  assert.equal(result.providerCount, 4);
  assert.equal(calls[1].options.headers.Authorization, "Bearer access-secret");
  assert.deepEqual(JSON.parse(calls[1].options.body), { tenant_id: "tenant-1", enquiry_id: "enquiry-1", confirm_synthetic_only: true });
});

test("does not allow four-provider synthetic drafting without authentication", async () => {
  const client = createAuthClient({ supabaseUrl: "https://example.supabase.co", anonKey: "public-key", fetchImpl: async () => { throw new Error("unexpected network"); } });
  await assert.rejects(client.generateFourProviderSyntheticDraft("tenant-1", "enquiry-1"), /Sign in/);
});



test("queues authenticated E.V.O. code generation, repair and hosted video research commands", async () => {
  const calls = [];
  const queuedIds = [
    "00000000-0000-4000-8000-000000000123",
    "00000000-0000-4000-8000-000000000456",
    "00000000-0000-4000-8000-000000000789"
  ];
  let queued = 0;
  const client = createAuthClient({
    supabaseUrl: "https://example.supabase.co", anonKey: "public-key",
    fetchImpl: mockFetch([
      ["/auth/v1/token?grant_type=password", "POST", { access_token: "owner-token", user: { id: "owner-1" } }],
      ["/rest/v1/rpc/evo_enqueue_workspace_command", "POST", () => queuedIds[queued++]],
      ["/rest/v1/rpc/evo_get_workspace_command", "POST", { id: queuedIds[0], command: "code_generate", status: "completed" }],
    ], calls),
  });
  await client.signIn("owner@example.com", "password");
  assert.equal(await client.enqueueWorkspaceCommand("code_generate", { goal: "Add a test", files: [] }), queuedIds[0]);
  assert.equal(await client.enqueueWorkspaceCommand("code_repair", { goal: "Repair test", attempt: 1 }), queuedIds[1]);
  const videoPayload = { targetUrl: "https://www.youtube.com/watch?v=abcDEF12345", maxVideos: 1, watchSeconds: 60 };
  assert.equal(await client.enqueueWorkspaceCommand("video_research", videoPayload), queuedIds[2]);
  assert.equal((await client.getWorkspaceCommand(queuedIds[0])).command, "code_generate");
  assert.ok(calls.slice(1).every(call => call.options.headers.Authorization === "Bearer owner-token"));
  assert.deepEqual(JSON.parse(calls[3].options.body), { p_command: "video_research", p_payload: videoPayload });
  await assert.rejects(client.enqueueWorkspaceCommand("arbitrary_shell", {}), /Unsupported/);
});

test("queues authenticated persistent engineering tasks and Codespaces lifecycle commands", async () => {
  const calls = [];
  const queuedIds = Array.from({ length: 9 }, (_, i) => "00000000-0000-4000-8000-" + String(i + 500).padStart(12, "0"));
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
  assert.deepEqual(JSON.parse(calls[6].options.body), { p_command: "codespaces_status", p_payload: {} });
  await assert.rejects(client.enqueueWorkspaceCommand("workspace_shell", {}), /Unsupported/);
});


test("Cloud Shell queue allows only fixed replica and pinned video research tasks", async () => {
  const calls = [];
  const client = createAuthClient({
    supabaseUrl: "https://example.supabase.co", anonKey: "public-key",
    fetchImpl: mockFetch([
      ["/auth/v1/token?grant_type=password", "POST", { access_token: "access-secret", user: { id: "u1" } }],
      ["/rest/v1/rpc/evo_cloud_shell_enqueue_task", "POST", "task-id"],
    ], calls),
  });
  await client.signIn("founder@example.com", "password");
  await assert.rejects(client.enqueueCloudShellTask("11111111-1111-4111-8111-111111111111", "bash"), /Invalid Cloud Shell/);
  assert.equal(await client.enqueueCloudShellTask("11111111-1111-4111-8111-111111111111", "full_replica_transfer"), "task-id");
  assert.equal(JSON.parse(calls[1].options.body).p_task_id, "full_replica_transfer");
  assert.equal(await client.enqueueCloudShellTask("11111111-1111-4111-8111-111111111111", "youtube_video_research_ZieW_OSkuiQ"), "task-id");
  assert.equal(JSON.parse(calls[2].options.body).p_task_id, "youtube_video_research_ZieW_OSkuiQ");
});
