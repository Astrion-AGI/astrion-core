import test from "node:test";
import assert from "node:assert/strict";
import { SupabaseDmpGuardianAuditStore } from "./dmp-guardian-audit-store.mjs";

const sprintId = "dmp-audit-sprint-001";
function fixture() {
  const rows = [];
  const calls = [];
  const store = new SupabaseDmpGuardianAuditStore({
    supabaseUrl: "https://example.supabase.co",
    serviceKey: "service-key",
    fetchImpl: async (url, options) => {
      const name = String(url).split("/").pop();
      const body = JSON.parse(options.body);
      calls.push({ name, body });
      if (name === "evo_get_dmp_guardian_audit_records") {
        return new Response(JSON.stringify(structuredClone(rows)), { status: 200, headers: { "content-type": "application/json" } });
      }
      if (name === "evo_append_dmp_guardian_audit") {
        if ((rows.at(-1)?.record_hash ?? "GENESIS") !== body.p_previous_hash) {
          return new Response(JSON.stringify({ code: "40001", message: "compare-and-swap conflict" }), { status: 400, headers: { "content-type": "application/json" } });
        }
        const entry = {
          sequence: rows.length + 1,
          previous_hash: body.p_previous_hash,
          record: body.p_record,
          record_hash: body.p_record_hash
        };
        rows.push(entry);
        return new Response(JSON.stringify({ ...entry, sprint_id: sprintId }), { status: 200, headers: { "content-type": "application/json" } });
      }
      return new Response("not found", { status: 404 });
    }
  });
  return { store, rows, calls };
}


test("defaults to the documented five bounded append attempts", () => {
  const { store } = fixture();
  assert.equal(store.maxAppendRetries, 5);
});

test("appends and verifies a durable per-sprint SHA-256 audit chain", async () => {
  const { store, rows, calls } = fixture();
  const first = await store.append({ sprintId, kind: "review", taskId: "founder-task-0001", decision: "allow_untrusted_data" });
  const second = await store.append({ sprintId, kind: "review", taskId: "agent-task-0001", decision: "allow_untrusted_data" });
  const verified = await store.verify(sprintId);
  assert.equal(verified.valid, true);
  assert.equal(verified.count, 2);
  assert.equal(verified.head, second.recordHash);
  assert.equal(await store.hasRecordHash(first.recordHash, sprintId), true);
  const persistedRecord = await store.getRecordByHash(first.recordHash, sprintId);
  assert.equal(persistedRecord.event.taskId, "founder-task-0001");
  assert.equal(await store.getRecordByHash(first.recordHash, "dmp-other-sprint-001"), null);
  assert.equal(await store.hasRecordHash("0".repeat(64), sprintId), false);
  assert.equal(rows.length, 2);
  assert.ok(calls.some(call => call.name === "evo_append_dmp_guardian_audit"));
});

test("Guardian schema preflight requires the real audit RPC and a valid empty chain", async () => {
  const store = new SupabaseDmpGuardianAuditStore({
    supabaseUrl: "https://example.supabase.co", serviceKey: "service-key",
    fetchImpl: async (url, options) => {
      assert.ok(String(url).endsWith("/rpc/evo_get_dmp_guardian_audit_records"));
      assert.deepEqual(JSON.parse(options.body), { p_sprint_id: "dmp-readiness-probe" });
      return new Response("[]", { status: 200, headers: { "content-type": "application/json" } });
    }
  });
  assert.deepEqual(await store.probe(), { available: true, recordsVerified: 0 });
  const unavailable = new SupabaseDmpGuardianAuditStore({
    supabaseUrl: "https://example.supabase.co", serviceKey: "service-key",
    fetchImpl: async () => new Response(JSON.stringify({ code: "PGRST202", message: "function not found" }), { status: 404 })
  });
  await assert.rejects(() => unavailable.probe(), /audit RPC failed/);
});

test("rejects tampered records and invalid hash chains", async () => {
  const { store, rows } = fixture();
  await store.append({ sprintId, kind: "review", taskId: "founder-task-0001" });
  rows[0].record.event.taskId = "tampered-task";
  assert.equal((await store.verify(sprintId)).valid, false);
  assert.equal(await store.hasRecordHash(rows[0].record_hash, sprintId), false);
  await assert.rejects(() => store.append({ sprintId, kind: "review", taskId: "next-task-0001" }), /integrity check failed/);
});

test("retries a database compare-and-swap conflict by refreshing the chain head", async () => {
  const rows = [];
  let firstAppend = true;
  const store = new SupabaseDmpGuardianAuditStore({
    supabaseUrl: "https://example.supabase.co", serviceKey: "service-key",
    fetchImpl: async (url, options) => {
      const name = String(url).split("/").pop();
      const body = JSON.parse(options.body);
      if (name === "evo_get_dmp_guardian_audit_records") return new Response(JSON.stringify(structuredClone(rows)), { status: 200 });
      if (name === "evo_append_dmp_guardian_audit" && firstAppend) {
        firstAppend = false;
        const other = { ...body.p_record, event: { kind: "concurrent-owner-task" } };
        const otherHash = (await import("node:crypto")).createHash("sha256").update(JSON.stringify(Object.fromEntries(Object.keys(other).sort().map(k=>[k,other[k]])))).digest("hex");
        rows.push({ sequence: 1, previous_hash: "GENESIS", record: other, record_hash: otherHash });
        return new Response(JSON.stringify({ code: "40001", message: "compare-and-swap conflict" }), { status: 400 });
      }
      const entry = { sequence: rows.length + 1, previous_hash: body.p_previous_hash, record: body.p_record, record_hash: body.p_record_hash };
      rows.push(entry);
      return new Response(JSON.stringify({ ...entry, sprint_id: sprintId }), { status: 200 });
    }
  });
  const result = await store.append({ sprintId, kind: "review", taskId: "founder-task-0001" });
  assert.equal((await store.verify(sprintId)).valid, true);
  assert.equal(result.recordHash, rows[1].record_hash);
});

test("supports Supabase secret API keys without treating them as JWT bearer tokens", async () => {
  let captured = null;
  const secretKey = "sb_secret_" + "s".repeat(32);
  const store = new SupabaseDmpGuardianAuditStore({
    supabaseUrl: "https://example.supabase.co",
    serviceKey: secretKey,
    fetchImpl: async (_url, options) => {
      captured = options;
      return new Response("[]", { status: 200, headers: { "content-type": "application/json" } });
    }
  });
  await store.getRecords(sprintId);
  assert.equal(captured.headers.apikey, secretKey);
  assert.equal(Object.hasOwn(captured.headers, "authorization"), false);
});


test("rejects RPC redirects without retrying or forwarding Guardian credentials", async () => {
  let calls = 0;
  const store = new SupabaseDmpGuardianAuditStore({
    supabaseUrl: "https://example.supabase.co",
    serviceKey: "sb_secret_" + "s".repeat(32),
    fetchImpl: async (_url, options) => {
      calls++;
      assert.equal(options.redirect, "error");
      throw new TypeError("redirect mode is set to error");
    }
  });
  await assert.rejects(
    () => store.rpc("evo_get_dmp_guardian_audit_records", { p_sprint_id: sprintId }),
    /redirect mode is set to error/
  );
  assert.equal(calls, 1, "redirect rejection must be terminal");
});

test("uses only HTTPS and the two allowlisted audit RPCs", async () => {
  assert.throws(() => new SupabaseDmpGuardianAuditStore({ supabaseUrl: "http://example.supabase.co", serviceKey: "x" }), /HTTPS/);
  const { store } = fixture();
  await assert.rejects(() => store.rpc("evo_delete_dmp_guardian_audit", {}), /Unsupported/);
});
