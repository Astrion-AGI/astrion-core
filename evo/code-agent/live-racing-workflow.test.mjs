import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

test("live Racing proposal workflow pins supported actions and confirms free-only provider use", async () => {
  const workflow = await readFile(new URL("../../.github/workflows/evo-live-racing-proposal.yml", import.meta.url), "utf8");
  assert.ok(workflow.includes("actions/cache@0400d5f644dc74513175e3cd8d07132dd4860809"));
  assert.ok(workflow.includes("astrion-racing-free-tier-usage-"));
  for (const provider of ["GROQ", "OPENROUTER", "CLOD", "CLOUDFLARE"]) {
    assert.ok(workflow.includes("ASTRION_" + provider + "_FREE_TIER_CONFIRMED: ${{"));
  }
  assert.ok(workflow.includes("vars.ASTRION_EVO_FREE_PROVIDER_CONFIRMED == 'true'"));
  assert.ok(workflow.includes("secrets.ASTRION_CLOUDFLARE_FREE_TIER_CONFIRMED == 'true'"));
  assert.doesNotMatch(workflow, /ASTRION_(?:GROQ|OPENROUTER|CLOD|CLOUDFLARE)_FREE_TIER_CONFIRMED: 'true'/);
  assert.ok(workflow.includes("feat/racing-route-race-progress"));
  assert.match(workflow, /workflow_dispatch:/);
  assert.match(workflow, /schedule:/);
  assert.ok(workflow.includes("cron: \"0 */6 * * *\""));
  assert.match(workflow, /objective:/);
  assert.match(workflow, /ASTRION_RACING_OBJECTIVE:/);
  assert.match(workflow, /contents: read/);
  assert.doesNotMatch(workflow, /contents: write|pull-requests: write|actions: write/);
});

test("live proposal inspects the generalized circuit production chain instead of the legacy oval", async () => {
  const source = await readFile(new URL("./live-racing-proposal.mjs", import.meta.url), "utf8");
  for (const path of [
    "track_definition.gd",
    "track_spline_sampler.gd",
    "track_mesh_generator.gd",
    "track_runoff_generator.gd",
    "scenery_anchor_generator.gd",
    "scenery_batch_planner.gd",
    "track_factory_runtime.gd",
    "track_factory_runtime_regression.gd"
  ]) assert.ok(source.includes(path), "missing circuit source: " + path);
  assert.ok(!source.includes("main.gd"));
  assert.ok(!source.includes("racing_regression.gd"));
  assert.ok(source.includes("TrackDefinition Dictionary validation"));
  assert.ok(source.includes("TrackFactoryRuntime composition"));
});
