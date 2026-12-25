import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

test("hosted control worker is disabled by default until the owner sets its activation variable", async () => {
  const workflow = await readFile(new URL("../../.github/workflows/evo-hosted-control-worker.yml", import.meta.url), "utf8");
  assert.ok(workflow.includes("CONTROL_WORKER_ENABLED:"));
  assert.ok(workflow.includes("vars.ASTRION_EVO_CONTROL_WORKER_ENABLED"));
  assert.ok(workflow.includes('== "true" &&'));
  assert.ok(workflow.includes("Hosted control worker disabled by default"));
  assert.ok(workflow.includes("if: steps.guard.outputs.ready == 'true'"));
});

test("Groq credentials and Codespace provisioning require separate free-provider confirmation", async () => {
  const workflow = await readFile(new URL("../../.github/workflows/evo-hosted-control-worker.yml", import.meta.url), "utf8");
  assert.ok(workflow.includes("vars.ASTRION_EVO_FREE_PROVIDER_CONFIRMED"));
  assert.ok(workflow.includes("secrets.ASTRION_GROQ_API_KEY || ''"));
  assert.ok(workflow.includes("ASTRION_EVO_HOSTED_ENGINEERING_ENABLED: \"false\""));
  assert.ok(workflow.includes("Provision protected E.V.O. browser runtime in the Codespace"));
});
