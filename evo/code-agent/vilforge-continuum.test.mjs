import test from "node:test";
import assert from "node:assert/strict";
import {
  createVilforgeContinuumMission,
  appendVilforgeMissionEvent,
  assertVilforgeContinuumIntegrity,
  isVilforgeEngineeringTask,
  updateVilforgeContinuumForTask,
  getVilforgeVIEEvidencePackage
} from "./vilforge-continuum.mjs";
import { createEvolutionaryResearchRun, recordResearchEvidence, advanceEvolutionaryResearchStage, recordResearchObservation } from "./evolutionary-research-engine.mjs";

const sha1 = "a".repeat(40);
const sha256 = "b".repeat(64);
const at = "2027-01-01T12:00:00.000Z";
const task = {
  taskId: "inferno-task-0001",
  repository: "Astrion-AGI/astrion-core",
  objective: "Improve ASTRION INFERNO R bodywork",
  proposal: { files: [{ path: "games/astrion-racing/scripts/main.gd" }] }
};

test("VIE completes only from audited footage evidence with a linked observation", () => {
  let run = createEvolutionaryResearchRun({
    runId: "eirp-vie-001", missionId: task.taskId,
    objective: "Observe INFERNO R real-world reference footage.",
    ownerId: "owner-001", createdAt: at
  });
  run = recordResearchEvidence(run, {
    id: "video-001", kind: "external_source",
    sourceRef: "https://example.test/inferno-onboard.mp4",
    summary: "Reference onboard footage for visual and dynamic analysis.",
    sha256, observedAt: at
  }, { actor: "owner-001", at });
  run = advanceEvolutionaryResearchStage(run, { to: "understand", actor: "owner-001", at });
  run = recordResearchObservation(run, {
    id: "obs-001",
    statement: "The reference footage shows progressive body pitch under acceleration.",
    evidenceIds: ["video-001"], confidence: "medium"
  }, { actor: "owner-001", at });
  const evidence = getVilforgeVIEEvidencePackage(run);
  assert.ok(evidence);
  assert.match(evidence.artifactHash, /^[a-f0-9]{64}$/);
  assert.deepEqual(evidence.evidenceIds, ["video-001"]);
  assert.deepEqual(evidence.observationIds, ["obs-001"]);
  assert.equal(evidence.sourceBytesIndependentlyVerified, false);
  assert.throws(() => getVilforgeVIEEvidencePackage(run, { taskId: "another-task-0001", ownerId: "owner-001" }), /different engineering mission/);
});

test("VIE does not treat owner-request text or unattached media as visual evidence", () => {
  const run = createEvolutionaryResearchRun({
    runId: "eirp-vie-002", missionId: task.taskId,
    objective: "Await actual visual evidence.", ownerId: "owner-001", createdAt: at
  });
  assert.equal(getVilforgeVIEEvidencePackage(run), null);
});

test("creates a stable INFERNO R mission with explicit evidence and review gates", () => {
  const mission = createVilforgeContinuumMission({ taskId: task.taskId, baseSha: sha1, at });
  assert.equal(mission.missionId, "astrion-inferno-r");
  assert.equal(mission.vehicleId, "ASTRION-INFERNO-R");
  assert.equal(mission.stages.VIE.status, "awaiting_evidence");
  assert.equal(mission.stages.LBD.status, "awaiting_evidence");
  assert.equal(mission.stages.FORGE.status, "pending");
  assert.equal(mission.stages.RENDERED_INSPECTION.status, "pending");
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
  const forgedStage = structuredClone(mission);
  forgedStage.stages.FORGE.status = "completed";
  assert.throws(() => assertVilforgeContinuumIntegrity(forgedStage), /stage state does not match/);
});

test("keeps one vehicle mission across distinct task IDs and source commits", () => {
  const mission = createVilforgeContinuumMission({ taskId: task.taskId, baseSha: sha1, at });
  const next = updateVilforgeContinuumForTask({ ...task, taskId: "other-task-0001", vilforgeContinuum: mission }, {
    baseSha: "c".repeat(40),
    stageUpdates: [{ type: "new_task_linked", stage: null, status: "pending", sourceCommit: "c".repeat(40), details: { objective: "Next INFERNO R engineering increment." } }],
    at
  });
  assert.equal(next.vilforgeContinuum.missionId, "astrion-inferno-r");
  assert.equal(next.vilforgeContinuum.baselineCommit, sha1);
  assert.equal(next.vilforgeContinuum.events.at(-1).taskId, "other-task-0001");
  assert.equal(next.vilforgeContinuum.events.at(-1).sourceCommit, "c".repeat(40));
});

test("adds durable VILFORGE checkpoints to racing tasks without altering unrelated tasks", () => {
  assert.equal(isVilforgeEngineeringTask(task), true);
  const next = updateVilforgeContinuumForTask(task, { baseSha: sha1, at });
  assert.equal(next.vilforgeContinuum.missionId, "astrion-inferno-r");
  assert.equal(next.vilforgeContinuum.events[0].taskId, task.taskId);
  const unrelated = { ...task, objective: "Improve a website", proposal: { files: [{ path: "web/app.js" }] } };
  assert.equal(updateVilforgeContinuumForTask(unrelated, { baseSha: sha1 }), unrelated);
});

test("does not deduplicate an identical artifact across different engineering tasks", () => {
  let first = createVilforgeContinuumMission({ taskId: task.taskId, baseSha: sha1, at });
  first = appendVilforgeMissionEvent(first, {
    type: "lbd_design_bound", taskId: task.taskId, stage: "LBD",
    status: "completed", artifactHash: sha256, sourceCommit: sha1, at,
    details: { proposalBound: true }
  });
  const nextTask = {
    ...task, taskId: "inferno-task-0002",
    vilforgeContinuum: first
  };
  const updated = updateVilforgeContinuumForTask(nextTask, {
    baseSha: sha1,
    stageUpdates: [{
      type: "lbd_design_bound", stage: "LBD", status: "completed",
      artifactHash: sha256, sourceCommit: sha1, details: { proposalBound: true }
    }],
    at: "2027-01-01T12:05:00.000Z"
  });
  assert.equal(updated.vilforgeContinuum.revision, 2);
  assert.equal(updated.vilforgeContinuum.events.at(-1).taskId, "inferno-task-0002");
});
