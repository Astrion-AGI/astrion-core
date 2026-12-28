import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

test("live Racing proposal workflow pins supported actions and confirms free-only provider use", async () => {
  const workflow = await readFile(new URL("../../.github/workflows/evo-live-racing-proposal.yml", import.meta.url), "utf8");
  assert.ok(workflow.includes("actions/cache@0400d5f644dc74513175e3cd8d07132dd4860809"));
  assert.ok(workflow.includes("astrion-racing-free-tier-usage-"));
  for (const provider of ["GROQ", "OPENROUTER", "CLOD", "CLOUDFLARE"]) {
    assert.ok(workflow.includes("ASTRION_" + provider + "_FREE_TIER_CONFIRMED: 'true'"));
  }
  assert.match(workflow, /workflow_dispatch:/);
  assert.match(workflow, /feat\/racing-ai-wet-traffic-braking/);
  assert.match(workflow, /objective:/);
  assert.match(workflow, /ASTRION_RACING_OBJECTIVE:/);
  assert.match(workflow, /permissions:\n  contents: read\n  checks: read/);
  assert.doesNotMatch(workflow, /contents: write|pull-requests: write|actions: write/);
});
