import test from "node:test";
import assert from "node:assert/strict";
import { createMissionBWorkstreamDescriptors, DMP_MISSION_B_WORKSTREAM_KEYS } from "./dmp-mission-b-workstreams.mjs";

test("creates four stable and independently scoped Mission-B workstream descriptors", () => {
  const options = { sprintId: "dmp-mission-b-plan-001", repository: "Astrion-AGI/astrion-core", baseRef: "main" };
  const first = createMissionBWorkstreamDescriptors(options);
  const second = createMissionBWorkstreamDescriptors(options);
  assert.equal(first.length, 14);
  assert.deepEqual(first, second);
  assert.deepEqual(DMP_MISSION_B_WORKSTREAM_KEYS, ["evo-orchestrator", "dmp-runtime", "data-factory", "kse", "vie", "quadra-coordination", "continuum-ledger", "guardian-integrity", "capability-registry", "vilforge-specialists", "vilforge-aero-dynamics", "vilforge-power-structure", "vilforge-telemetry-simulation", "vilforge-visual-validation"]);
  assert.equal(new Set(first.map(task => task.sprintTaskId)).size, 14);
  assert.equal(new Set(first.map(task => task.engineeringTaskId)).size, 14);
  assert.ok(first.every(task => task.kind === "engineering_task" && task.domain === "engineering"));
  assert.deepEqual(first.map(task => task.workstreamKey), ["evo-orchestrator", "dmp-runtime", "data-factory", "kse", "vie", "quadra-coordination", "continuum-ledger", "guardian-integrity", "capability-registry", "vilforge-specialists", "vilforge-aero-dynamics", "vilforge-power-structure", "vilforge-telemetry-simulation", "vilforge-visual-validation"]);
  assert.ok(first.every(task => task.repository === options.repository && task.baseRef === "main"));
  assert.ok(first.every(task => task.paths.length > 0 && task.suite));
  const allPaths = first.flatMap(task => task.paths);
  assert.equal(new Set(allPaths).size, allPaths.length, "independent workstreams must not claim the same file");
  assert.ok(first[2].paths.includes("evo/browser-agent/data-factory.mjs"));
  assert.ok(first.some(task => task.workstreamKey === "quadra-coordination"));
  assert.ok(first.some(task => task.workstreamKey === "continuum-ledger"));
  assert.ok(first.some(task => task.workstreamKey === "guardian-integrity"));
  assert.ok(first.some(task => task.workstreamKey === "vilforge-aero-dynamics"));
  assert.ok(first.some(task => task.workstreamKey === "vilforge-visual-validation"));
  assert.ok(first.every(task => task.kind === "engineering_task" && task.domain === "engineering"));
});

test("rejects unsafe Mission-B plan identity, repository, base ref and evidence", () => {
  assert.throws(() => createMissionBWorkstreamDescriptors({ sprintId: "../unsafe" }), /stable DMP sprint ID/);
  assert.throws(() => createMissionBWorkstreamDescriptors({ sprintId: "dmp-plan-002", repository: "owner/../repo" }), /repository is invalid/);
  assert.throws(() => createMissionBWorkstreamDescriptors({ sprintId: "dmp-plan-003", baseRef: "../main" }), /base ref is invalid/);
  assert.throws(() => createMissionBWorkstreamDescriptors({ sprintId: "dmp-plan-004", evidence: [""] }), /evidence is invalid/);
});
