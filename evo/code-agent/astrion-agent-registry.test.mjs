import test from "node:test";
import assert from "node:assert/strict";
import {
  createAstrionRuntimeCapabilityRegistry, ASTRION_RUNTIME_AGENT_POLICY
} from "./astrion-agent-registry.mjs";
import { selectNextAgentImprovement } from "./dual-mission-runtime.mjs";

test("live registry lists E.V.O. as the only implemented agent and skips documented roles", () => {
  const registry = createAstrionRuntimeCapabilityRegistry({ evoWorkerRunnable: true });
  assert.equal(registry.agents.find(agent => agent.role === "EVO").runnable, true);
  assert.equal(registry.agents.filter(agent => agent.runnable).length, 1);
  assert.ok(registry.agents.find(agent => agent.role === "EVO").capabilities.includes("multi_provider_ai_coordination"));
  const capabilities = registry.agents.find(agent => agent.role === "EVO").capabilities;
  assert.ok(capabilities.includes("domain_skill_registry"));
  assert.ok(capabilities.includes("evidence_record_pipeline"));
  assert.ok(capabilities.includes("provenance_verified_knowledge_base"));
  assert.ok(capabilities.includes("knowledge_to_skill_proposals"));
  assert.ok(capabilities.includes("independent_skill_review"));
  assert.ok(registry.agents.find(agent => agent.role === "EVO").capabilities.includes("sentry_supervised_continuous_worker"));
  const selection = selectNextAgentImprovement(registry);
  assert.equal(selection.selected.role, "EVO");
  assert.deepEqual(selection.skipped.map(item => item.role).sort(), [...ASTRION_RUNTIME_AGENT_POLICY.documentedOnlyRoles, "ORCHESTRATOR"].sort());
  assert.equal(selection.skipped.find(item => item.role === "ORCHESTRATOR").reason, "implemented_not_runnable");
});

test("registry distinguishes implemented-but-unavailable E.V.O. from documented-only roles", () => {
  const registry = createAstrionRuntimeCapabilityRegistry({ evoWorkerRunnable: false });
  assert.equal(registry.agents.find(agent => agent.role === "EVO").status, "implemented_not_runnable");
  assert.equal(registry.agents.find(agent => agent.role === "ORCHESTRATOR").status, "implemented_not_runnable");
  assert.equal(registry.agents.find(agent => agent.role === "FORGE").status, "documented_only");
  assert.equal(selectNextAgentImprovement(registry).selected, null);
  assert.equal(registry.agents.find(agent => agent.role === "ORCHESTRATOR").implemented, true);
});

test("registry revision and availability are explicit", () => {
  const registry = createAstrionRuntimeCapabilityRegistry({ evoWorkerRunnable: true, revision: 7 });
  assert.equal(registry.revision, 7);
  assert.throws(() => createAstrionRuntimeCapabilityRegistry({ evoWorkerRunnable: "yes" }), /explicit/);
});
