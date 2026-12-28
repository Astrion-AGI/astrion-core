import test from "node:test";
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
