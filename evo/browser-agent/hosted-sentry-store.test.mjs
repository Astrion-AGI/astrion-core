import test from "node:test";
import assert from "node:assert/strict";
import { HostedSentryStore } from "./hosted-sentry-store.mjs";

const owner = "123e4567-e89b-42d3-a456-426614174000";
const snapshot = {
  schemaVersion: 2,
  evidence: [],
  failures: [],
  calibration: []
};

function response(value, ok = true, status = 200) {
  return {
    ok, status,
    async json() { return value; },
    async text() { return "revision conflict"; }
  };
}

test("hosted SENTRY store restores owner-isolated state and advances optimistic revisions", async () => {
  const calls = [];
  const fetchImpl = async (url, options) => {
    calls.push({ url, body: JSON.parse(options.body), headers: options.headers });
    if (url.endsWith("evo_get_browser_sentry_state")) return response({ revision: 4, snapshot });
    return response({ revision: 5, snapshot });
  };
  const store = new HostedSentryStore({
    supabaseUrl: "https://example.supabase.co",
    serviceKey: "server-only-secret",
    requestedBy: owner,
    fetchImpl
  });
  assert.deepEqual(await store.load(), snapshot);
  assert.equal(store.revision, 4);
  assert.deepEqual(await store.save(snapshot), { revision: 5 });
  assert.equal(store.revision, 5);
  assert.equal(calls[0].body.p_requested_by, owner);
  assert.equal(calls[1].body.p_expected_revision, 4);
  assert.equal(calls[0].headers.authorization, "Bearer server-only-secret");
});

test("hosted SENTRY store treats missing state as revision zero", async () => {
  const store = new HostedSentryStore({
    supabaseUrl: "https://example.supabase.co",
    serviceKey: "secret",
    requestedBy: owner,
    fetchImpl: async () => response(null)
  });
  assert.equal(await store.load(), null);
  assert.equal(store.revision, 0);
});

test("hosted SENTRY store rejects invalid owners, snapshots, and revision conflicts", async () => {
  assert.throws(() => new HostedSentryStore({
    supabaseUrl: "https://example.supabase.co", serviceKey: "secret", requestedBy: "not-a-uuid"
  }), /owner UUID/);
  const store = new HostedSentryStore({
    supabaseUrl: "https://example.supabase.co",
    serviceKey: "secret",
    requestedBy: owner,
    fetchImpl: async () => response(null, false, 409)
  });
  await assert.rejects(store.save({ schemaVersion: 1 }), /version-2/);
  await assert.rejects(store.save(snapshot), /HTTP 409.*revision conflict/);
});

test("hosted SENTRY store rejects malformed restored snapshots rather than resetting", async () => {
  const store = new HostedSentryStore({
    supabaseUrl: "https://example.supabase.co",
    serviceKey: "secret",
    requestedBy: owner,
    fetchImpl: async () => response({ revision: 1, snapshot: { schemaVersion: 2, evidence: [] } })
  });
  await assert.rejects(store.load(), /complete version-2/);
});


test("hosted SENTRY store does not send a bearer header for Supabase secret keys", async () => {
  let headers;
  const store = new HostedSentryStore({
    supabaseUrl: "https://example.supabase.co",
    serviceKey: "sb_secret_server_only",
    requestedBy: owner,
    fetchImpl: async (_url, options) => {
      headers = options.headers;
      return response(null);
    }
  });
  await store.load();
  assert.equal(headers.apikey, "sb_secret_server_only");
  assert.equal("authorization" in headers, false);
});
