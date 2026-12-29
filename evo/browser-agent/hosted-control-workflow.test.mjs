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
  assert.ok(workflow.includes("if: steps.guard.outputs.ready == 'true'"));
  assert.ok(workflow.includes('no explicitly confirmed free provider is configured.'));
  assert.ok(workflow.includes("GEMINI_FREE_CONFIRMED: ${{ secrets.ASTRION_GEMINI_FREE_TIER_CONFIRMED == 'true' && 'true' || vars.ASTRION_GEMINI_FREE_TIER_CONFIRMED }}"));
  assert.ok(workflow.includes("vars.ASTRION_EVO_FREE_PROVIDER_CONFIRMED == 'true' && secrets.ASTRION_GROQ_API_KEY || ''"));
  assert.ok(workflow.includes("ASTRION_EVO_FREE_PROVIDER_CONFIRMED:"));
  assert.ok(workflow.includes("ASTRION_GEMINI_API_KEY: ${{ secrets.ASTRION_GEMINI_API_KEY }}"));
  assert.ok(workflow.includes("ASTRION_GEMINI_FREE_TIER_CONFIRMED: ${{ secrets.ASTRION_GEMINI_FREE_TIER_CONFIRMED == 'true' && 'true' || vars.ASTRION_GEMINI_FREE_TIER_CONFIRMED == 'true' && 'true' || 'false' }}"));
});


test("hosted controller has narrowly scoped permission to dispatch the allowlisted workflow", async () => {
  const workflow = await readFile(new URL("../../.github/workflows/evo-hosted-control-worker.yml", import.meta.url), "utf8");
  assert.ok(workflow.includes("permissions:\n  contents: read\n  actions: write"));
  assert.ok(workflow.includes("GITHUB_TOKEN: ${{ github.token }}"));
  assert.ok(workflow.includes("run: node control-worker.mjs"));
});
