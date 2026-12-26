import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

test("live Racing proposal workflow pins a supported immutable cache action", async () => {
  const workflow = await readFile(new URL("../../.github/workflows/evo-live-racing-proposal.yml", import.meta.url), "utf8");
  assert.ok(workflow.includes("actions/cache@0400d5f644dc74513175e3cd8d07132dd4860809"));
  assert.match(workflow, /actions\\/cache@[0-9a-f]{40}/);
  assert.ok(workflow.includes("astrion-racing-free-tier-usage-"));
});
