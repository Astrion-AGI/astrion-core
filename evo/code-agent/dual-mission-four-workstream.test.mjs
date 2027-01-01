import test from "node:test";
import assert from "node:assert/strict";
import {
  createDualMissionSprint,
  claimRunnableTasks,
  checkpointSprintTask,
  verifySprintCheckpoint
} from "./dual-mission-runtime.mjs";

const ownerId = "123e4567-e89b-42d3-a456-426614174000";
const at = Date.parse("2027-01-01T12:00:00.000Z");

function task(taskId, agentRole, workstreamKey, resourceClaims = [], dependencies = []) {
  return {
    taskId,
    objective: "Exercise independently bounded " + workstreamKey + " work.",
    kind: "workstream_task",
    agentRole,
    dependencies,
    resourceClaims,
    payload: { workstreamKey, checkpointContract: "task-local-v1" },
    maxAttempts: 3
  };
}

test("Mission B admits four independently identified workstreams under founder reservation", () => {
  const sprint = createDualMissionSprint({
    sprintId: "mission-b-four-streams",
    founderMission: {
      missionId: "founder-delivery",
      requestedBy: ownerId,
      tasks: [{
        taskId: "founder-task-001",
        objective: "Preserve reserved founder delivery capacity.",
        kind: "founder_task",
        resourceClaims: ["founder:delivery"]
      }]
    },
    agentImprovementMission: {
      missionId: "agent-improvement",
      tasks: [
        task("evo-eng-task-01", "EVO_ENGINEERING_ORCHESTRATOR", "evo_engineering", ["repo:runtime"]),
        task("data-factory-task", "DATA_FACTORY_KB", "data_factory_kb", ["data:catalog"]),
        task("kse-workstream-1", "KSE", "kse", ["knowledge:graph"]),
        task("vie-workstream-01", "VIE", "vie", ["evidence:review"])
      ]
    },
    ownerId,
    maxConcurrency: 5,
    primaryReservedSlots: 1,
    createdAt: new Date(at).toISOString()
  });

  const scheduled = claimRunnableTasks(sprint, {
    workerId: "four-stream-test-worker",
    now: at,
    leaseMs: 30_000,
    maxClaims: 5
  });

  assert.equal(scheduled.claimed.length, 5);
  assert.deepEqual(
    scheduled.claimed.map(item => item.taskId).sort(),
    ["data-factory-task", "evo-eng-task-01", "founder-task-001", "kse-workstream-1", "vie-workstream-01"].sort()
  );
  assert.equal(scheduled.claimed.filter(item => item.track === "founder_delivery").length, 1);
  assert.equal(scheduled.claimed.filter(item => item.track === "agent_improvement").length, 4);
  assert.equal(new Set(scheduled.claimed.map(item => item.taskId)).size, 5);
});

test("Mission B workstreams retain independent checkpoints and block conflicting resources", () => {
  const sprint = createDualMissionSprint({
    sprintId: "mission-b-isolation",
    founderMission: {
      missionId: "founder-delivery",
      requestedBy: ownerId,
      tasks: [{
        taskId: "founder-task-002",
        objective: "Reserve founder capacity.",
        kind: "founder_task"
      }]
    },
    agentImprovementMission: {
      missionId: "agent-improvement",
      tasks: [
        task("evo-eng-task-02", "EVO_ENGINEERING_ORCHESTRATOR", "evo_engineering", ["repo:shared"]),
        task("data-factory-task2", "DATA_FACTORY_KB", "data_factory_kb", ["data:isolated"]),
        task("kse-workstream-2", "KSE", "kse", ["knowledge:isolated"]),
        task("vie-workstream-02", "VIE", "vie", ["repo:shared"])
      ]
    },
    ownerId,
    maxConcurrency: 5,
    primaryReservedSlots: 1,
    createdAt: new Date(at).toISOString()
  });

  const scheduled = claimRunnableTasks(sprint, {
    workerId: "isolation-test-worker",
    now: at,
    leaseMs: 30_000,
    maxClaims: 5
  });
  assert.equal(scheduled.claimed.length, 4, "one of the two shared-resource tasks must wait");
  assert.equal(scheduled.claimed.some(item => item.taskId === "evo-eng-task-02" && item.track === "agent_improvement"), true);
  assert.equal(scheduled.claimed.some(item => item.taskId === "vie-workstream-02"), false);

  const checkpointed = checkpointSprintTask(scheduled.sprint, {
    taskId: "data-factory-task2",
    workerId: "isolation-test-worker",
    leaseToken: scheduled.claimed.find(item => item.taskId === "data-factory-task2").lease.token,
    checkpoint: { stage: "schema-audit", cursor: "record-17", evidenceRefs: ["test:evidence:17"] },
    now: at + 1
  });
  const dataTask = checkpointed.tasks.find(item => item.taskId === "data-factory-task2");
  const evoTask = checkpointed.tasks.find(item => item.taskId === "evo-eng-task-02");
  assert.equal(dataTask.status, "checkpointed");
  assert.equal(verifySprintCheckpoint(dataTask), true);
  assert.equal(evoTask.status, "leased", "another workstream's lease remains isolated");
  assert.equal(evoTask.checkpoint, null, "another workstream's checkpoint is untouched");
});
