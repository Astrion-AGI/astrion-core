import test from "node:test";
import assert from "node:assert/strict";
import { createGitHubActionsCommandHandler } from "./github-actions-command.mjs";

const env = {
  ASTRION_GITHUB_APP_ID: "123",
  ASTRION_GITHUB_PRIVATE_KEY: "test-key",
  ASTRION_GITHUB_INSTALLATION_ID: "456"
};

test("dispatches only the approved Racing proposal through the GitHub App client", async () => {
  const calls = [];
  const handler = createGitHubActionsCommandHandler({
    env,
    clock: () => 1_000_000,
    clientFactory: options => ({
      dispatchRacingProposal: async sourceRef => {
        calls.push({ options, sourceRef });
        return { accepted: true, workflow: "E.V.O. Live ASTRION Racing Proposal" };
      }
    })
  });
  const result = await handler("github_dispatch_racing_proposal", {
    sourceRef: "feat/astrion-racing-foundation"
  }, "owner-uuid");
  assert.equal(result.accepted, true);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].sourceRef, "feat/astrion-racing-foundation");
});

test("requires an authenticated owner and refuses other commands and source refs", async () => {
  const handler = createGitHubActionsCommandHandler({ env, clientFactory: () => ({
    dispatchRacingProposal: async () => ({ accepted: true })
  }) });
  assert.equal(await handler("status", {}, "owner"), null);
  await assert.rejects(() => handler("github_dispatch_racing_proposal", {
    sourceRef: "feat/astrion-racing-foundation"
  }, null), /authenticated owner/i);
  await assert.rejects(() => handler("github_dispatch_racing_proposal", { sourceRef: "main" }, "owner"), /allowlisted/i);
});

test("fails closed without GitHub App credentials", async () => {
  const handler = createGitHubActionsCommandHandler({ env: {} });
  await assert.rejects(() => handler("github_dispatch_racing_proposal", {
    sourceRef: "feat/astrion-racing-foundation"
  }, "owner"), /credentials are not configured/i);
});

test("enforces a ten-minute dispatch cooldown", async () => {
  let now = 1_000_000;
  let calls = 0;
  const handler = createGitHubActionsCommandHandler({
    env, clock: () => now,
    clientFactory: () => ({ dispatchRacingProposal: async () => { calls++; return { accepted: true }; } })
  });
  const payload = { sourceRef: "feat/astrion-racing-foundation" };
  await handler("github_dispatch_racing_proposal", payload, "owner");
  await assert.rejects(() => handler("github_dispatch_racing_proposal", payload, "owner"), /cooldown/i);
  now += 10 * 60_000;
  await handler("github_dispatch_racing_proposal", payload, "owner");
  assert.equal(calls, 2);
});
