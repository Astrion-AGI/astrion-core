import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

test("production hosted control worker requires explicit owner activation before any worker steps", async () => {
  const workflow = await readFile(new URL("../../.github/workflows/evo-hosted-control-worker.yml", import.meta.url), "utf8");
  assert.ok(workflow.includes("CONTROL_WORKER_ENABLED: ${{ vars.ASTRION_EVO_CONTROL_WORKER_ENABLED }}"));
  assert.ok(workflow.includes('[[ "${CONTROL_WORKER_ENABLED}" == "true" &&'));
  assert.ok(workflow.includes("Hosted control worker disabled by default"));
  assert.ok(workflow.includes("if: steps.guard.outputs.ready == 'true'"));
});

test("production Groq credentials and Codespace provisioning require separate free-provider confirmation", async () => {
  const workflow = await readFile(new URL("../../.github/workflows/evo-hosted-control-worker.yml", import.meta.url), "utf8");
  assert.ok(workflow.includes("if: steps.guard.outputs.ready == 'true' && vars.ASTRION_EVO_FREE_PROVIDER_CONFIRMED == 'true'"));
  assert.ok(workflow.includes("vars.ASTRION_EVO_FREE_PROVIDER_CONFIRMED == 'true' && secrets.ASTRION_GROQ_API_KEY || ''"));
  assert.ok(workflow.includes("ASTRION_EVO_FREE_PROVIDER_CONFIRMED:"));
});


test("ephemeral hosted browser worker restores and persists owner-isolated SENTRY snapshots", async () => {
  const worker = await readFile(new URL("./control-worker.mjs", import.meta.url), "utf8");
  assert.ok(worker.includes('import { HostedSentryStore } from "./hosted-sentry-store.mjs"'));
  assert.ok(worker.includes("async function loadHostedSentryState(ownerId)"));
  assert.ok(worker.includes("async function persistHostedSentryState(ownerId)"));
  assert.ok(worker.includes("await hostedSentryStore.load()"));
  assert.ok(worker.includes("await hostedSentryStore.save(snapshot)"));
  assert.ok(worker.includes("childEnv.ASTRION_SENTRY_STATE_FILE = HOSTED_SENTRY_FILE"));
  assert.ok(worker.includes("await persistHostedSentryState(ownerId)"));
  assert.ok(worker.includes("hostedSentryOwner !== ownerId"));
  assert.ok(worker.includes("const stopped = await stop()"));
});


test("hosted worker revalidates exact engineering approval immediately before linked workspace writes", async () => {
  const worker = await readFile(new URL("./control-worker.mjs", import.meta.url), "utf8");
  const applyStart = worker.indexOf('if (request?.workspace === "apply")');
  const applyEnd = worker.indexOf('if (request?.workspace === "test")', applyStart);
  const applyBlock = worker.slice(applyStart, applyEnd);
  assert.ok(worker.includes("assertEngineeringWorkspaceApply"));
  assert.ok(applyBlock.indexOf("assertEngineeringWorkspaceApply(linkedTask.snapshot") >= 0);
  assert.ok(applyBlock.indexOf("assertEngineeringWorkspaceApply(linkedTask.snapshot") < applyBlock.indexOf("applyWorkspaceTaskChanges"));
  assert.ok(applyBlock.indexOf("assertEngineeringWorkspaceApply(linkedTask.snapshot") < applyBlock.indexOf("createWorkspaceTask"));
});
