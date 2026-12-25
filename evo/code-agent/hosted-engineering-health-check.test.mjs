import test from "node:test";
import assert from "node:assert/strict";
import {
  evaluateHostedEngineeringHealth,
  fetchHostedEngineeringHealth,
  formatHostedEngineeringHealthSummary,
  HOSTED_ENGINEERING_HEALTH_POLICY
} from "./hosted-engineering-health-check.mjs";

const now = Date.parse("2026-12-25T18:00:00.000Z");
const run = (overrides = {}) => ({
  id: 123, status: "completed", conclusion: "success",
  created_at: "2026-12-25T17:58:00.000Z",
  completed_at: "2026-12-25T17:59:00.000Z",
  ...overrides
});

test("reports disabled as intentional, without a false healthy claim", () => {
  assert.deepEqual(evaluateHostedEngineeringHealth({ enabled: false, runs: [], now }), {
    status: "disabled", healthy: true, shouldAlert: false,
    message: "Hosted engineering is intentionally disabled."
  });
});

test("reports a recent successful invocation healthy", () => {
  const result = evaluateHostedEngineeringHealth({ enabled: true, runs: [run()], now });
  assert.equal(result.status, "healthy");
  assert.equal(result.healthy, true);
  assert.equal(result.runId, 123);
});

test("alerts when enabled but the worker has never run", () => {
  const result = evaluateHostedEngineeringHealth({ enabled: true, runs: [], now });
  assert.equal(result.status, "never_ran");
  assert.equal(result.reason, "no_worker_runs");
  assert.equal(result.shouldAlert, true);
});

test("alerts immediately on a failed worker run", () => {
  const result = evaluateHostedEngineeringHealth({
    enabled: true, runs: [run({ conclusion: "failure" })], now
  });
  assert.equal(result.status, "failed");
  assert.equal(result.reason, "worker_failure");
});

test("alerts when the last successful run is stale", () => {
  const result = evaluateHostedEngineeringHealth({
    enabled: true,
    runs: [run({ completed_at: "2026-12-25T17:20:00.000Z" })],
    now
  });
  assert.equal(result.status, "stale");
  assert.equal(result.reason, "worker_run_stale");
});

test("accepts a recent active invocation but detects a stuck one", () => {
  const active = run({ status: "in_progress", conclusion: null, run_started_at: "2026-12-25T17:55:00.000Z" });
  assert.equal(evaluateHostedEngineeringHealth({ enabled: true, runs: [active], now }).status, "running");
  const stuck = { ...active, run_started_at: "2026-12-25T17:40:00.000Z" };
  assert.equal(evaluateHostedEngineeringHealth({ enabled: true, runs: [stuck], now }).reason, "worker_invocation_stuck");
});

test("fails closed for missing or invalid run history and timestamps", () => {
  assert.equal(evaluateHostedEngineeringHealth({ enabled: true, runs: null, now }).status, "unknown");
  assert.equal(evaluateHostedEngineeringHealth({ enabled: true, runs: [run({ completed_at: "bad" })], now }).reason, "invalid_run_timestamp");
});

test("does not make an API call while disabled", async () => {
  let calls = 0;
  const result = await fetchHostedEngineeringHealth({
    repository: "Astrion-AGI/astrion-core", token: "unused",
    enabled: false, now, fetchImpl: async () => { calls++; }
  });
  assert.equal(result.status, "disabled");
  assert.equal(calls, 0);
});

test("defaults to main and sends the token as an auth header", async () => {
  let request;
  const result = await fetchHostedEngineeringHealth({
    repository: "Astrion-AGI/astrion-core", token: "test-token",
    enabled: true, now,
    fetchImpl: async (url, options) => {
      request = { url, options };
      return { ok: true, json: async () => ({ workflow_runs: [run()] }) };
    }
  });
  assert.equal(result.status, "healthy");
  assert.match(request.url, /evo-hosted-engineering-worker\.yml\/runs\?branch=main&per_page=1$/);
  assert.equal(request.options.headers.authorization, "Bearer test-token");
  assert.equal(request.options.headers.accept, "application/vnd.github+json");
});

test("never puts credentials or response payloads into health results", async () => {
  const result = await fetchHostedEngineeringHealth({
    repository: "Astrion-AGI/astrion-core", token: "sensitive-token",
    enabled: true, now,
    fetchImpl: async () => ({ ok: false, status: 403 })
  });
  assert.equal(JSON.stringify(result).includes("sensitive-token"), false);
  assert.equal(result.reason, "github_api_http_403");
});

test("publishes a read-only, no-provider health policy", () => {
  assert.equal(HOSTED_ENGINEERING_HEALTH_POLICY.readOnly, true);
  assert.equal(HOSTED_ENGINEERING_HEALTH_POLICY.claimsTasks, false);
  assert.equal(HOSTED_ENGINEERING_HEALTH_POLICY.changesTaskState, false);
  assert.equal(HOSTED_ENGINEERING_HEALTH_POLICY.disabledByDefault, true);
});

test("formats a concise owner-readable workflow summary without raw payloads", () => {
  const summary = formatHostedEngineeringHealthSummary({
    status: "stale", message: "The latest successful run is stale.",
    runId: 456, secret: "must not appear"
  });
  assert.ok(summary.includes("Status: **stale**"));
  assert.match(summary, /latest successful run is stale/);
  assert.match(summary, /Worker run: 456/);
  assert.equal(summary.includes("must not appear"), false);
});

test("queries the exact current workflow ref, including slash-separated branch names", async () => {
  let requestedUrl = "";
  const result = await fetchHostedEngineeringHealth({
    repository: "Astrion-AGI/astrion-core", token: "test-token",
    enabled: true, ref: "feat/astrion-racing-foundation", now,
    fetchImpl: async url => {
      requestedUrl = url;
      return { ok: true, json: async () => ({ workflow_runs: [run()] }) };
    }
  });
  assert.equal(result.status, "healthy");
  assert.match(requestedUrl, /\\?branch=feat%2Fastrion-racing-foundation&per_page=1$/);
});

test("rejects unsafe refs without making a GitHub API request", async () => {
  let calls = 0;
  const result = await fetchHostedEngineeringHealth({
    repository: "Astrion-AGI/astrion-core", token: "test-token",
    enabled: true, ref: "../main", now,
    fetchImpl: async () => { calls++; return { ok: true, json: async () => ({ workflow_runs: [run()] }) }; }
  });
  assert.equal(result.status, "unknown");
  assert.equal(result.reason, "invalid_run_history");
  assert.equal(calls, 0);
});
