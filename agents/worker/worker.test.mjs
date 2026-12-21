import test from "node:test";
import assert from "node:assert/strict";
import { SupabaseTaskQueue } from "./supabase-queue.mjs";
import { processNextTask } from "./worker.mjs";

const sample = {
  id: "00000000-0000-4000-8000-000000000001",
  task_id: "ASTRION-001",
  objective: "Review the public ASTRION project documentation",
  owner_agent: "ORCHESTRATOR",
  deliverable: "A short review plan",
  acceptance_criteria: ["Identify relevant documentation gaps"],
  requested_actions: ["read_project_docs"],
  risk_level: "low",
  approval_required: false,
  input_refs: [],
};

test("queue client claims with the fixed RPC and server-only headers", async () => {
  let request;
  const queue = new SupabaseTaskQueue({
    url: "https://example.supabase.co",
    serviceKey: "server-secret",
    fetchImpl: async (url, options) => {
      request = { url: String(url), options };
      return new Response(JSON.stringify([sample]), { status: 200 });
    },
  });
  assert.deepEqual(await queue.claimNext("worker-01"), sample);
  assert.equal(request.url, "https://example.supabase.co/rest/v1/rpc/claim_next_agent_task");
  assert.equal(request.options.method, "POST");
  assert.equal(request.options.redirect, "error");
  assert.equal(request.options.headers.Authorization, "Bearer server-secret");
  assert.deepEqual(JSON.parse(request.options.body), { worker_name: "worker-01", lease_seconds: 300 });
});

test("queue client rejects insecure endpoints and invalid leases", async () => {
  assert.throws(() => new SupabaseTaskQueue({ url: "http://example.supabase.co", serviceKey: "x" }), /official HTTPS/);
  assert.throws(() => new SupabaseTaskQueue({ url: "https://attacker.example", serviceKey: "x" }), /official HTTPS/);
  assert.throws(() => new SupabaseTaskQueue({ url: "https://example.supabase.co:8443", serviceKey: "x" }), /official HTTPS/);
  const queue = new SupabaseTaskQueue({ url: "https://example.supabase.co", serviceKey: "x", fetchImpl: async () => new Response("[]") });
  assert.rejects(queue.claimNext("worker-01", 5), /leaseSeconds/);
});

test("worker records a safe dry-run plan without external effects", async () => {
  const calls = [];
  const queue = {
    claimNext: async () => sample,
    finish: async input => { calls.push(input); return true; },
  };
  const runtime = {
    submit: async (task, options) => {
      assert.equal(options.adapter, "dry_run");
      assert.equal(task.status, "proposed");
      return { decision: "plan_ready", status: "dry_run_completed", reasons: [], plan: { execution_mode: "supervised_plan_only" } };
    },
  };
  const result = await processNextTask({ queue, runtime, workerId: "worker-01" });
  assert.deepEqual(result, { outcome: "completed", task_id: "ASTRION-001", decision: "plan_ready" });
  assert.equal(calls.length, 1);
  assert.equal(calls[0].status, "completed");
  assert.equal(calls[0].result.external_side_effects, false);
});

test("worker preserves approval gates and does not mislabel them as failures", async () => {
  let finished;
  const queue = {
    claimNext: async () => ({ ...sample, risk_level: "high", approval_required: true, approval_reason: "Founder review required" }),
    finish: async input => { finished = input; return true; },
  };
  const runtime = {
    submit: async () => ({ decision: "approval_required", status: "approval_required", reasons: ["Founder review required"], plan: null }),
  };
  const result = await processNextTask({ queue, runtime, workerId: "worker-01" });
  assert.equal(result.outcome, "approval_required");
  assert.equal(finished.status, "approval_required");
  assert.equal(finished.failure, null);
});

test("worker reports a lost lease instead of claiming completion", async () => {
  const queue = { claimNext: async () => sample, finish: async () => false };
  const runtime = { submit: async () => ({ decision: "plan_ready", status: "dry_run_completed", reasons: [], plan: {} }) };
  const result = await processNextTask({ queue, runtime, workerId: "worker-01" });
  assert.equal(result.outcome, "lease_lost");
});

test("queue client enforces the response limit while streaming", async () => {
  const queue = new SupabaseTaskQueue({
    url: "https://example.supabase.co",
    serviceKey: "server-secret",
    fetchImpl: async () => new Response(new ReadableStream({
      start(controller) {
        controller.enqueue(new Uint8Array(40 * 1024));
        controller.enqueue(new Uint8Array(30 * 1024));
        controller.close();
      },
    }), { status: 200 }),
  });
  await assert.rejects(queue.claimNext("worker-01"), /response exceeded the configured size limit/);
});
