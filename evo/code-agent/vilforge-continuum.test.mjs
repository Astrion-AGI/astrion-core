import test from "node:test";
import assert from "node:assert/strict";
import {
  createVilforgeContinuumMission,
  appendVilforgeMissionEvent,
  assertVilforgeContinuumIntegrity,
  isVilforgeEngineeringTask,
  updateVilforgeContinuumForTask
} from "./vilforge-continuum.mjs";

const sha1 = "a".repeat(40);
const sha256 = "b".repeat(64);
const at = "2027-01-01T12:00:00.000Z";
const task = {
  taskId: "inferno-task-0001",
  repository: "Astrion-AGI/astrion-core",
  objective: "Improve ASTRION INFERNO R bodywork",
  proposal: { files: [{ path: "games/astrion-racing/scripts/main.gd" }] }
};

test("creates a stable INFERNO R mission with explicit evidence and review gates", () => {
  const mission = createVilforgeContinuumMission({ taskId: task.taskId, baseSha: sha1, at });
  assert.equal(mission.missionId, "astrion-inferno-r");
  assert.equal(mission.vehicleId, "ASTRION-INFERNO-R");
  assert.equal(mission.stages.VIE.status, "awaiting_evidence");
  assert.equal(mission.stages.LBD.status, "awaiting_evidence");
  assert.equal(mission.stages.FORGE.status, "pending");
  assert.equal(mission.stages.INDEPENDENT_REVIEW.status, "pending");
  assert.equal(assertVilforgeContinuumIntegrity(mission), true);
});

test("appends immutable stage receipts and requires hashes for completed stages", () => {
  let mission = createVilforgeContinuumMission({ taskId: task.taskId, baseSha: sha1, at });
  assert.throws(() => appendVilforgeMissionEvent(mission, {
    type: "forge_completed", stage: "FORGE", status: "completed", at
  }), /SHA-256/);
  mission = appendVilforgeMissionEvent(mission, {
    type: "forge_started", stage: "FORGE", status: "in_progress", sourceCommit: sha1, at
  });
  mission = appendVilforgeMissionEvent(mission, {
    type: "forge_completed", stage: "FORGE", status: "completed", artifactHash: sha256, sourceCommit: sha1, at
  });
  assert.equal(mission.stages.FORGE.status, "completed");
  assert.equal(mission.events[2].previousHash, mission.events[1].hash);
  assert.equal(assertVilforgeContinuumIntegrity(mission), true);
});

test("rejects modified or reordered checkpoint history", () => {
  const mission = createVilforgeContinuumMission({ taskId: task.taskId, baseSha: sha1, at });
  const corrupted = structuredClone(mission);
  corrupted.events[0].details.policy = "silently bypass gates";
  assert.throws(() => assertVilforgeContinuumIntegrity(corrupted), /integrity/);
});

test("binds the mission to the exact task and baseline commit", () => {
  const mission = createVilforgeContinuumMission({ taskId: task.taskId, baseSha: sha1, at });
  assert.throws(() => updateVilforgeContinuumForTask({ ...task, vilforgeContinuum: mission }, {
    baseSha: "c".repeat(40), at
  }), /different task or baseline/);
});

test("adds durable VILFORGE checkpoints to racing tasks without altering unrelated tasks", () => {
  assert.equal(isVilforgeEngineeringTask(task), true);
  const next = updateVilforgeContinuumForTask(task, { baseSha: sha1, at });
  assert.equal(next.vilforgeContinuum.missionId, "astrion-inferno-r");
  assert.equal(next.vilforgeContinuum.taskId, task.taskId);
  const unrelated = { ...task, objective: "Improve a website", proposal: { files: [{ path: "web/app.js" }] } };
  assert.equal(updateVilforgeContinuumForTask(unrelated, { baseSha: sha1 }), unrelated);
});
