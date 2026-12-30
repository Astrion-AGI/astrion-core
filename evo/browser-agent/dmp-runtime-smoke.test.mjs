import test from "node:test";
import { readFileSync } from "node:fs";
import assert from "node:assert/strict";
import {
  createDualMissionSprint, claimRunnableTasks, DMP_RUNTIME_POLICY
} from "../code-agent/dual-mission-runtime.mjs";

test("DMP runtime module is loadable by the E.V.O. worker test environment", () => {
  const sprint = createDualMissionSprint({
    sprintId: "dmp-smoke-sprint-001",
    maxConcurrency: 2,
    founderMission: {
      missionId: "dmp-smoke-founder-001",
      tasks: [{ taskId: "dmp-smoke-founder-task", objective: "Preserve founder delivery." }]
    },
    agentImprovementMission: {
      missionId: "dmp-smoke-maintenance-001",
      tasks: [{ taskId: "dmp-smoke-agent-task", objective: "Improve runnable agents.", agentRole: "FORGE" }]
    }
  });
  const result = claimRunnableTasks(sprint, { workerId: "dmp-smoke-worker", now: 1_800_000_000_000 });
  assert.equal(result.claimed.length, 2);
  assert.equal(DMP_RUNTIME_POLICY.persistenceRequiredForOperationalStatus, true);
});



test("hosted DMP activation performs live sprint and independent Guardian schema preflight", () => {
  const worker = readFileSync(new URL("./control-worker.mjs", import.meta.url), "utf8");
  assert.ok(worker.includes("await Promise.all([dmpSprintStore.probe(), dmpGuardianAuditStore.probe()])"),
    "DMP cannot activate on environment flags alone");
  assert.ok(worker.includes("persistence_schema_preflight_failed"),
    "missing production RPCs must leave DMP disabled with a specific reason");
  const readinessBlock = worker.slice(worker.indexOf("let DMP_READINESS"), worker.indexOf("const dmpWorkerId"));
  assert.ok(readinessBlock.indexOf("try {") < readinessBlock.indexOf("new DualMissionSprintStore"),
    "store construction failures must be caught by the fail-closed readiness gate");
  assert.ok(readinessBlock.includes("dmpSprintStore = null;") && readinessBlock.includes("dmpGuardianAuditStore = null;"),
    "failed schema preflight must discard both partially constructed stores");
  assert.ok(worker.indexOf("await Promise.all([dmpSprintStore.probe(), dmpGuardianAuditStore.probe()])") <
    worker.indexOf("const dmpGuardianProcess = DMP_ENABLED ? await startDmpGuardianProcess"),
    "persistent schema verification must precede Guardian startup");
});

test("hosted controller receives all three DMP activation gates and defaults each to false", () => {
  const workflow = readFileSync(new URL("../../.github/workflows/evo-hosted-control-worker.yml", import.meta.url), "utf8");
  const names = [
    "ASTRION_EVO_DMP_ENABLED",
    "ASTRION_DMP_MIGRATION_VERIFIED",
    "ASTRION_DMP_BACKUP_VERIFIED"
  ];
  for (const name of names) {
    const binding = name + ": ${{ vars." + name + " == 'true' && 'true' || 'false' }}";
    assert.ok(workflow.includes(binding), name + " must be passed from an explicit repository variable with a false default");
  }
  const workerStep = workflow.split("- name: Run bounded queue consumer")[1] ?? "";
  assert.ok(names.every(name => workerStep.includes(name)), "all three gates must reach the hosted worker process");
});
