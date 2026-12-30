import test from "node:test";
import assert from "node:assert/strict";
import { createOrchestratorPlan, ORCHESTRATOR_AGENT_POLICY } from "./orchestrator-agent.mjs";
import { createAstrionRuntimeCapabilityRegistry } from "./astrion-agent-registry.mjs";

const now = Date.parse("2026-12-30T12:00:00.000Z");
const registry = createAstrionRuntimeCapabilityRegistry({ evoWorkerRunnable: true });
const base = {
  sprintId: "orchestrator-stage1",
  founderMission: {
    missionId: "founder-mission-001",
    tasks: [
      { taskId: "founder-task-001", objective: "Deliver the founder request.", agentRole: "EVO", resourceClaims: ["games/racing"] },
      { taskId: "founder-task-002", objective: "Verify the delivery.", agentRole: "EVO", dependencies: ["founder-task-001"], resourceClaims: ["games/racing"] }
    ]
  },
  registry,
  agentImprovementMissionId: "agent-maintenance-001",
  agentImprovementTaskId: "agent-task-001",
  agentImprovementObjective: "Improve the E.V.O. runtime.",
  maxConcurrency: 2,
  primaryReservedSlots: 1,
  now,
  createdAt: new Date(now).toISOString()
};

test("builds a versioned founder/maintenance DAG and a bounded schedule preview", () => {
  const plan = createOrchestratorPlan(base);
  assert.equal(plan.schemaVersion, 1);
  assert.equal(plan.sprint.tasks.length, 3);
  assert.equal(plan.selectedAgentRole, "EVO");
  assert.equal(plan.schedulePreview.readyNow.length, 2);
  assert.ok(plan.schedulePreview.readyNow.some(task => task.track === "founder_delivery"));
  assert.ok(plan.schedulePreview.readyNow.some(task => task.track === "agent_improvement"));
  assert.deepEqual(plan.missionGraph.find(task => task.taskId === "founder-task-002").dependencies, ["founder-task-001"]);
  assert.equal(plan.previewOnly, true);
  assert.equal(plan.persistsState, false);
  assert.equal(plan.executesTasks, false);
});

test("schedule preview never mutates the returned persisted sprint snapshot", () => {
  const plan = createOrchestratorPlan(base);
  assert.ok(plan.sprint.tasks.every(task => task.status === "queued"));
  assert.ok(plan.sprint.tasks.every(task => task.lease === null));
  assert.equal(plan.sprint.revision, 0);
});

test("honours founder capacity and conflicting resource claims", () => {
  const plan = createOrchestratorPlan({
    ...base,
    founderMission: {
      missionId: "founder-mission-002",
      tasks: [
        { taskId: "founder-task-011", objective: "First task.", agentRole: "EVO", resourceClaims: ["shared/module"] },
        { taskId: "founder-task-012", objective: "Conflicting task.", agentRole: "EVO", resourceClaims: ["shared/module"] }
      ]
    },
    agentImprovementMissionId: "agent-maintenance-002",
    agentImprovementTaskId: "agent-task-002",
    agentImprovementObjective: "Independent maintenance."
  });
  assert.equal(plan.schedulePreview.readyNow.filter(task => task.track === "founder_delivery").length, 1);
  assert.equal(plan.schedulePreview.readyNow.some(task => task.taskId === "founder-task-012"), false);
});

test("rejects dependency cycles and unknown dependencies before scheduling", () => {
  assert.throws(() => createOrchestratorPlan({
    ...base,
    founderMission: {
      missionId: "founder-mission-003",
      tasks: [
        { taskId: "founder-task-021", objective: "A", dependencies: ["founder-task-022"] },
        { taskId: "founder-task-022", objective: "B", dependencies: ["founder-task-021"] }
      ]
    }
  }), /cycle/);
  assert.throws(() => createOrchestratorPlan({
    ...base,
    founderMission: {
      missionId: "founder-mission-004",
      tasks: [{ taskId: "founder-task-031", objective: "A", dependencies: ["missing-task-001"] }]
    }
  }), /Unknown dependency/);
});

test("fails closed when no implemented runnable agent is available", () => {
  const unavailable = createAstrionRuntimeCapabilityRegistry({ evoWorkerRunnable: false });
  assert.throws(() => createOrchestratorPlan({ ...base, registry: unavailable }), /No implemented and runnable/);
});

test("policy keeps the first orchestrator stage non-runnable and non-executing", () => {
  assert.equal(ORCHESTRATOR_AGENT_POLICY.implemented, true);
  assert.equal(ORCHESTRATOR_AGENT_POLICY.runnable, false);
  assert.equal(ORCHESTRATOR_AGENT_POLICY.executesTasks, false);
  assert.equal(ORCHESTRATOR_AGENT_POLICY.mayPublish, false);
  assert.equal(ORCHESTRATOR_AGENT_POLICY.mayMerge, false);
  assert.equal(ORCHESTRATOR_AGENT_POLICY.mayDeploy, false);
});
