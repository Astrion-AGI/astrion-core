import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import path from "node:path";
import { validateRegistry } from "./validate-registry.mjs";

const here = path.dirname(fileURLToPath(import.meta.url));
const registry = JSON.parse(await readFile(path.join(here, "agent-registry.json"), "utf8"));

test("committed ASTRION agent registry passes validation", () => {
  assert.deepEqual(validateRegistry(registry), []);
  assert.equal(registry.agents.length, 16);
  assert.ok(registry.agents.every(agent => agent.status === "documented" || agent.status === "proposed"));
});

test("rejects duplicate agent IDs", () => {
  const invalid = structuredClone(registry);
  invalid.agents.push(structuredClone(invalid.agents[0]));
  assert.ok(validateRegistry(invalid).some(error => error.includes("Duplicate agent id")));
});

test("rejects missing approval boundaries", () => {
  const invalid = structuredClone(registry);
  invalid.agents[0].approval_required_for = [];
  assert.ok(validateRegistry(invalid).some(error => error.includes("missing mandatory approval gate")));
});

test("rejects false operational status claims in design-only registry", () => {
  const invalid = structuredClone(registry);
  invalid.registry_status = "operational";
  assert.ok(validateRegistry(invalid).some(error => error.includes("design_only")));
});

test("rejects missing prohibited-action lists", () => {
  const invalid = structuredClone(registry);
  delete invalid.agents[2].prohibited_actions;
  assert.ok(validateRegistry(invalid).some(error => error.includes("prohibited_actions")));
});
