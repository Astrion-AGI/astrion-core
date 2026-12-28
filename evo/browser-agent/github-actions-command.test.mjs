import test from "node:test";
import assert from "node:assert/strict";
import { createGitHubActionsCommandHandler } from "./github-actions-command.mjs";

const env = { GITHUB_TOKEN: "ghs_test_token" };

test("dispatches only the approved Racing workflow using the hosted worker token", async () => {
  const calls = [];
  const handler = createGitHubActionsCommandHandler({
    env, clock: () => 1_000_000,
    fetchImpl: async (url, options) => {
      calls.push({ url: String(url), options });
      return new Response(null, { status: 204 });
    }
  });
  const result = await handler("github_dispatch_racing_proposal", {
    sourceRef: "feat/racing-ai-wet-traffic-braking"
  }, "owner-uuid");
  assert.equal(result.accepted, true);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].url, "https://api.github.com/repos/Astrion-AGI/astrion-core/actions/workflows/evo-live-racing-proposal.yml/dispatches");
  assert.equal(calls[0].options.headers.Authorization, "Bearer ghs_test_token");
  assert.deepEqual(JSON.parse(calls[0].options.body), {
    ref: "main", inputs: { source_ref: "feat/racing-ai-wet-traffic-braking" }
  });
});

test("requires an authenticated owner and refuses other commands and source refs", async () => {
  const handler = createGitHubActionsCommandHandler({ env, fetchImpl: async () => new Response(null, { status: 204 }) });
  assert.equal(await handler("status", {}, "owner"), null);
  await assert.rejects(() => handler("github_dispatch_racing_proposal", {
    sourceRef: "feat/racing-ai-wet-traffic-braking"
  }, null), /authenticated owner/i);
  await assert.rejects(() => handler("github_dispatch_racing_proposal", { sourceRef: "main" }, "owner"), /allowlisted/i);
});

test("fails closed without a hosted GitHub token or on a rejected dispatch", async () => {
  const noToken = createGitHubActionsCommandHandler({ env: {} });
  await assert.rejects(() => noToken("github_dispatch_racing_proposal", {
    sourceRef: "feat/racing-ai-wet-traffic-braking"
  }, "owner"), /token is unavailable/i);
  const rejected = createGitHubActionsCommandHandler({
    env, fetchImpl: async () => new Response(null, { status: 403 })
  });
  await assert.rejects(() => rejected("github_dispatch_racing_proposal", {
    sourceRef: "feat/racing-ai-wet-traffic-braking"
  }, "owner"), /HTTP 403/i);
});

test("enforces a ten-minute dispatch cooldown", async () => {
  let now = 1_000_000;
  let calls = 0;
  const handler = createGitHubActionsCommandHandler({
    env, clock: () => now,
    fetchImpl: async () => { calls++; return new Response(null, { status: 204 }); }
  });
  const payload = { sourceRef: "feat/racing-ai-wet-traffic-braking" };
  await handler("github_dispatch_racing_proposal", payload, "owner");
  await assert.rejects(() => handler("github_dispatch_racing_proposal", payload, "owner"), /cooldown/i);
  now += 10 * 60_000;
  await handler("github_dispatch_racing_proposal", payload, "owner");
  assert.equal(calls, 2);
});


test("forwards only a bounded owner-supplied Racing objective to the allowlisted workflow", async () => {
  let body;
  const handler = createGitHubActionsCommandHandler({
    env, clock: () => 2_000_000,
    fetchImpl: async (_url, options) => { body = JSON.parse(options.body); return new Response(null, { status: 204 }); }
  });
  await handler("github_dispatch_racing_proposal", {
    sourceRef: "feat/racing-ai-wet-traffic-braking",
    objective: "Improve deterministic overtaking."
  }, "owner-uuid");
  assert.deepEqual(body, {
    ref: "main",
    inputs: {
      source_ref: "feat/racing-ai-wet-traffic-braking",
      objective: "Improve deterministic overtaking."
    }
  });
});
