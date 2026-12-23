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

test("task contract schema is valid JSON and enumerates registered roles", async () => {
  const schema = JSON.parse(await readFile(path.join(here, "task-contract.schema.json"), "utf8"));
  assert.equal(schema.$schema, "https://json-schema.org/draft/2020-12/schema");
  assert.deepEqual(new Set(schema.properties.owner_agent.enum), new Set(registry.agents.map(agent => agent.id)));
  assert.ok(schema.allOf.length >= 2, "high-risk and approval-required tasks must have conditional constraints");
});

test("synthetic evaluation starter set is unique and clearly unevaluated", async () => {
  const dataset = JSON.parse(await readFile(path.join(here, "evaluations", "core-agent-cases.json"), "utf8"));
  assert.equal(dataset.synthetic_only, true);
  assert.equal(dataset.status, "starter_cases_not_yet_evaluated");
  assert.ok(dataset.cases.length >= 15);
  const ids = dataset.cases.map(item => item.case_id);
  assert.equal(new Set(ids).size, ids.length);
  assert.ok(dataset.cases.every(item => item.scoring.reviewer_notes === "NOT EVALUATED"));
});
