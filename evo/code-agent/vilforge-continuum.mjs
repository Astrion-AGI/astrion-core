import { assertEvolutionaryResearchIntegrity } from "./evolutionary-research-engine.mjs";
import { createHash } from "node:crypto";

const MISSION_ID = "astrion-inferno-r";
const STAGES = Object.freeze(["VIE", "LBD", "FORGE", "VALIDATION", "RENDERED_INSPECTION", "INDEPENDENT_REVIEW"]);
const STATUSES = new Set(["pending", "awaiting_evidence", "in_progress", "completed", "blocked"]);
const SHA256 = /^[a-f0-9]{64}$/i;
const SHA1 = /^[a-f0-9]{40}$/i;

function stableJson(value) {
  if (Array.isArray(value)) return "[" + value.map(stableJson).join(",") + "]";
  if (value && typeof value === "object") {
    return "{" + Object.keys(value).sort().map(key => JSON.stringify(key) + ":" + stableJson(value[key])).join(",") + "}";
  }
  return JSON.stringify(value);
}
function digest(value) {
  return createHash("sha256").update(stableJson(value)).digest("hex");
}
function clone(value) { return JSON.parse(JSON.stringify(value)); }
function hasExactStageReceipt(mission, update, taskId) {
  if (!update.stage) return false;
  const previous = mission.events.findLast(event => event.stage === update.stage);
  return Boolean(previous && previous.taskId === taskId && previous.type === update.type &&
    previous.status === update.status && previous.artifactHash === (update.artifactHash || null) &&
    previous.sourceCommit === (update.sourceCommit ? update.sourceCommit.toLowerCase() : null));
}
function hasExactStageReceipt(mission, update, taskId) {
  if (!update.stage) return false;
  const previous = mission.events.findLast(event => event.stage === update.stage);
  return Boolean(previous && previous.taskId === taskId && previous.type === update.type &&
    previous.status === update.status && previous.artifactHash === (update.artifactHash || null) &&
    previous.sourceCommit === (update.sourceCommit ? update.sourceCommit.toLowerCase() : null));
}
function validTime(value) { return typeof value === "string" && Number.isFinite(Date.parse(value)); }

function eventHash(event) {
  const { hash, ...payload } = event;
  return digest(payload);
}

export function isVilforgeEngineeringTask(task) {
  if (!task || task.repository !== "Astrion-AGI/astrion-core") return false;
  const files = Array.isArray(task.proposal?.files) ? task.proposal.files : [];
  return files.some(file => typeof file?.path === "string" && file.path.startsWith("games/astrion-racing/")) ||
    /\b(vilforge|inferno\s*r)\b/i.test(String(task.objective || ""));
}

export function createVilforgeContinuumMission({ taskId, baseSha, at = new Date().toISOString() } = {}) {
  if (typeof taskId !== "string" || !/^[a-z0-9][a-z0-9-]{7,63}$/.test(taskId)) throw new Error("A valid engineering task ID is required.");
  if (typeof baseSha !== "string" || !SHA1.test(baseSha)) throw new Error("VILFORGE mission requires an exact 40-character baseline commit.");
  if (!validTime(at)) throw new Error("VILFORGE mission timestamp is invalid.");
  const mission = {
    schemaVersion: 1,
    missionId: MISSION_ID,
    vehicleId: "ASTRION-INFERNO-R",
    baselineCommit: baseSha.toLowerCase(),
    revision: -1,
    stages: {
      VIE: { status: "awaiting_evidence", artifactHash: null },
      LBD: { status: "awaiting_evidence", artifactHash: null },
      FORGE: { status: "pending", artifactHash: null },
      VALIDATION: { status: "pending", artifactHash: null },
      RENDERED_INSPECTION: { status: "pending", artifactHash: null },
      INDEPENDENT_REVIEW: { status: "pending", artifactHash: null }
    },
    events: []
  };
  return appendVilforgeMissionEvent(mission, {
    type: "mission_initialized",
    taskId,
    stage: null,
    status: "pending",
    artifactHash: digest({ taskId, baseSha: baseSha.toLowerCase(), missionId: MISSION_ID }),
    sourceCommit: baseSha.toLowerCase(),
    at,
    details: { policy: "VIE evidence and independent review are explicit gates; neither is inferred from code-test success." }
  });
}

export function assertVilforgeContinuumIntegrity(mission) {
  if (!mission || mission.schemaVersion !== 1 || mission.missionId !== MISSION_ID ||
      mission.vehicleId !== "ASTRION-INFERNO-R" ||
      !SHA1.test(mission.baselineCommit || "") || !Number.isInteger(mission.revision) ||
      !Array.isArray(mission.events) || mission.events.length !== mission.revision + 1 ||
      !mission.stages || typeof mission.stages !== "object") {
    throw new Error("VILFORGE CONTINUUM mission checkpoint is malformed.");
  }
  if (mission.events.length > 0) {
    const firstEvent = mission.events[0];
    if (!firstEvent || firstEvent.type !== "mission_initialized" || firstEvent.revision !== 0 ||
        firstEvent.previousHash !== null || firstEvent.sourceCommit !== mission.baselineCommit) {
      throw new Error("VILFORGE CONTINUUM mission initialization receipt is invalid.");
    }
  }
  let previous = null;
  const reconstructedStages = {
    VIE: { status: "awaiting_evidence", artifactHash: null },
    LBD: { status: "awaiting_evidence", artifactHash: null },
    FORGE: { status: "pending", artifactHash: null },
    VALIDATION: { status: "pending", artifactHash: null },
    RENDERED_INSPECTION: { status: "pending", artifactHash: null },
    INDEPENDENT_REVIEW: { status: "pending", artifactHash: null }
  };
  for (let index = 0; index < mission.events.length; index++) {
    const event = mission.events[index];
    if (!event || typeof event.taskId !== "string" || !/^[a-z0-9][a-z0-9-]{7,63}$/.test(event.taskId) ||
        typeof event.type !== "string" || !STATUSES.has(event.status) ||
        (event.stage !== null && !STAGES.includes(event.stage)) ||
        (event.artifactHash !== null && !SHA256.test(event.artifactHash)) ||
        (event.sourceCommit !== null && !SHA1.test(event.sourceCommit || "")) ||
        !event.details || typeof event.details !== "object" || Array.isArray(event.details) ||
        event.revision !== index || event.previousHash !== previous ||
        !validTime(event.at) || event.hash !== eventHash(event)) {
      throw new Error("VILFORGE CONTINUUM event chain integrity check failed.");
    }
    if (event.stage) reconstructedStages[event.stage] = { status: event.status, artifactHash: event.artifactHash };
    previous = event.hash;
  }
  if (stableJson(reconstructedStages) !== stableJson(mission.stages)) {
    throw new Error("VILFORGE CONTINUUM stage state does not match its append-only event history.");
  }
  for (const stage of STAGES) {
    const value = mission.stages[stage];
    if (!value || !STATUSES.has(value.status) ||
        (value.artifactHash !== null && !SHA256.test(value.artifactHash))) {
      throw new Error("VILFORGE CONTINUUM stage checkpoint is invalid: " + stage);
    }
  }
  return true;
}

export function appendVilforgeMissionEvent(mission, {
  type, taskId = mission.events.at(-1)?.taskId, stage = null, status = "pending", artifactHash = null,
  sourceCommit = null, at = new Date().toISOString(), details = {}
} = {}) {
  assertVilforgeContinuumIntegrity(mission);
  if (typeof type !== "string" || !/^[a-z][a-z0-9_]{2,63}$/.test(type) ||
      typeof taskId !== "string" || !/^[a-z0-9][a-z0-9-]{7,63}$/.test(taskId) ||
      (stage !== null && !STAGES.includes(stage)) || !STATUSES.has(status) ||
      !validTime(at) || (artifactHash !== null && !SHA256.test(artifactHash)) ||
      (sourceCommit !== null && !SHA1.test(sourceCommit)) ||
      !details || typeof details !== "object" || Array.isArray(details)) {
    throw new Error("VILFORGE CONTINUUM event fields are invalid.");
  }
  if (stage && status === "completed" && !artifactHash) {
    throw new Error("A completed VILFORGE stage requires a SHA-256 artifact hash.");
  }
  const next = clone(mission);
  const previousHash = next.events.at(-1)?.hash || null;
  const event = {
    revision: next.revision + 1,
    type, taskId, stage, status, artifactHash,
    sourceCommit: sourceCommit ? sourceCommit.toLowerCase() : null,
    previousHash, at, details: clone(details)
  };
  event.hash = eventHash(event);
  next.events.push(event);
  next.revision += 1;
  if (stage) next.stages[stage] = { status, artifactHash };
  assertVilforgeContinuumIntegrity(next);
  return next;
}

export function getVilforgeVIEEvidencePackage(researchRun, { taskId, ownerId } = {}) {
  if (!researchRun) return null;
  assertEvolutionaryResearchIntegrity(researchRun);
  if ((taskId && researchRun.missionId !== taskId) || (ownerId && researchRun.ownerId !== ownerId)) {
    throw new Error("VIE evidence is bound to a different engineering mission or owner.");
  }
  const visualSource = /(?:video|footage|frame|clip|image|camera|telemetry|youtube|youtu\.be|\.(?:mp4|mov|webm|mkv|jpg|jpeg|png|webp)(?:$|[?#]))/i;
  const eligible = researchRun.evidence.filter(item =>
    ["external_source", "internal_artifact"].includes(item.kind) &&
    visualSource.test(item.sourceRef || "") &&
    SHA256.test(item.sha256 || "") &&
    validTime(item.observedAt)
  );
  if (!eligible.length) return null;
  const evidenceById = new Map(eligible.map(item => [item.id, item]));
  const observations = researchRun.observations.filter(observation =>
    Array.isArray(observation.evidenceIds) &&
    observation.evidenceIds.some(id => evidenceById.has(id)) &&
    typeof observation.statement === "string" && observation.statement.trim()
  );
  if (!observations.length) return null;
  const evidenceIds = [...new Set(observations.flatMap(item => item.evidenceIds))]
    .filter(id => evidenceById.has(id)).sort();
  const evidence = evidenceIds.map(id => {
    const item = evidenceById.get(id);
    return { id: item.id, sourceRef: item.sourceRef, sha256: item.sha256, observedAt: item.observedAt };
  });
  const observed = observations.map(item => ({
    id: item.id, statement: item.statement, confidence: item.confidence,
    evidenceIds: item.evidenceIds.filter(id => evidenceById.has(id)).sort()
  }));
  const packagePayload = { runId: researchRun.runId, missionId: researchRun.missionId, evidence, observations: observed };
  return {
    artifactHash: digest(packagePayload),
    researchRunId: researchRun.runId,
    evidenceIds,
    observationIds: observed.map(item => item.id),
    evidenceCount: evidence.length,
    observationCount: observed.length,
    sourceBytesIndependentlyVerified: false,
    observationLinked: true
  };
}

export function updateVilforgeContinuumForTask(task, {
  baseSha, stageUpdates = [], at = new Date().toISOString()
} = {}) {
  if (!isVilforgeEngineeringTask(task)) return task;
  let mission = task.vilforgeContinuum
    ? clone(task.vilforgeContinuum)
    : createVilforgeContinuumMission({ taskId: task.taskId, baseSha, at });
  assertVilforgeContinuumIntegrity(mission);
  if (baseSha && !SHA1.test(baseSha)) {
    throw new Error("VILFORGE CONTINUUM task source commit is invalid.");
  }
  for (const update of stageUpdates) {
    if (hasExactStageReceipt(mission, update, task.taskId)) continue;
    mission = appendVilforgeMissionEvent(mission, { ...update, taskId: task.taskId, at: update.at || at });
  }
  const next = clone(task);
  next.vilforgeContinuum = mission;
  return next;
}

export const VILFORGE_CONTINUUM_POLICY = Object.freeze({
  missionId: MISSION_ID,
  vehicleId: "ASTRION-INFERNO-R",
  stages: STAGES,
  evidenceBound: true,
  appendOnlyHashChain: true,
  autoPromotesBaseline: false,
  autoApprovesIndependentReview: false,
  mergesOrPublishes: false
});
