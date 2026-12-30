import test from "node:test";
import assert from "node:assert/strict";
import { createCodespacesCommandHandler } from "./codespaces-command.mjs";

const env = {
  ASTRION_CODESPACES_TOKEN: "github_pat_test",
  ASTRION_CODESPACE_NAME: "probable-space-goggles-r7v5gv79wpq5c55qw"
};

test("hosted Codespaces commands use the GitHub lifecycle client directly", async () => {
  const calls = [];
  const handler = createCodespacesCommandHandler({
    env: { ...env, ASTRION_CODESPACES_BUDGET_VERIFIED: "true", ASTRION_CODESPACES_START_APPROVED: "true" },
    clientFactory: options => {
      calls.push({ type: "construct", options });
      return {
        status: async () => ({ state: "Available", repository: options.owner + "/" + options.repo }),
        control: async action => ({ action, accepted: true })
      };
    }
  });
  assert.deepEqual(await handler("codespaces_status", "owner-uuid"), {
    state: "Available", repository: "Astrion-AGI/astrion-core"
  });
  assert.deepEqual(await handler("codespaces_start", "owner-uuid"), { action: "start", accepted: true });
  assert.deepEqual(await handler("codespaces_stop", "owner-uuid"), { action: "stop", accepted: true });
  assert.deepEqual(await handler("codespaces_restart", "owner-uuid"), { action: "restart", accepted: true });
  assert.equal(calls.length, 1, "one validated client is reused for the invocation");
  assert.equal(calls[0].options.codespaceName, env.ASTRION_CODESPACE_NAME);
  assert.equal(calls[0].options.token, env.ASTRION_CODESPACES_TOKEN);
});

test("GUARDIAN blocks start and restart unless budget is verified and owner approval is explicit", async () => {
  for (const flags of [
    {},
    { ASTRION_CODESPACES_BUDGET_VERIFIED: "true" },
    { ASTRION_CODESPACES_START_APPROVED: "true" },
    { ASTRION_CODESPACES_BUDGET_VERIFIED: "false", ASTRION_CODESPACES_START_APPROVED: "true" }
  ]) {
    const handler = createCodespacesCommandHandler({ env: { ...env, ...flags } });
    await assert.rejects(() => handler("codespaces_start", "owner-uuid"), /GUARDIAN blocked Codespaces start/);
    await assert.rejects(() => handler("codespaces_restart", "owner-uuid"), /GUARDIAN blocked Codespaces start/);
  }
});

test("Codespaces lifecycle commands fail closed when hosted credentials are missing", async () => {
  const noToken = createCodespacesCommandHandler({ env: { ...env, ASTRION_CODESPACES_TOKEN: "" } });
  await assert.rejects(() => noToken("codespaces_stop", "owner-uuid"), /ASTRION_CODESPACES_TOKEN is not configured/);
  const noName = createCodespacesCommandHandler({ env: { ...env, ASTRION_CODESPACE_NAME: "" } });
  await assert.rejects(() => noName("codespaces_status", "owner-uuid"), /ASTRION_CODESPACE_NAME is not configured/);
});

test("lifecycle commands require an authenticated owner", async () => {
  const handler = createCodespacesCommandHandler({ env });
  await assert.rejects(() => handler("codespaces_start", null), /authenticated owner is required/);
});

test("unrelated commands are not intercepted", async () => {
  const handler = createCodespacesCommandHandler({ env: {} });
  assert.equal(await handler("navigate"), null);
});
