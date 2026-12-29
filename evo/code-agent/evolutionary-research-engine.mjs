import { createHash } from "node:crypto";

export const EIRP_STAGES = Object.freeze([
  "learn", "understand", "predict", "invent", "experiment", "validate", "evolve"
]);
const ZERO_HASH = "0".repeat(64);
const SHA256 = /^[a-f0-9]{64}$/;
const ID = /^[a-z0-9][a-z0-9-]{2,63}$/;
const EVIDENCE_KINDS = new Set(["external_source", "user_input", "internal_artifact", "test_result"]);
const DIRECTIONS = new Set(["increase", "decrease", "maintain"]);
const DECISIONS = new Set(["adopt", "iterate", "reject", "hold"]);

function clone(value) {
  return JSON.parse(JSON.stringify(value));
}

function stable(value) {
  if (Array.isArray(value)) return "[" + value.map(stable).join(",") + "]";
  if (value && typeof value === "object") {
    return "{" + Object.keys(value).sort().map(key => JSON.stringify(key) + ":" + stable(value[key])).join(",") + "}";
  }
  return JSON.stringify(value);
}

function hash(value) {
  return createHash("sha256").update(typeof value === "string" ? value : stable(value), "utf8").digest("hex");
}

function experimentProposalPayload(item) {
  return {
    id: item.id, inventionId: item.inventionId, change: item.change, control: item.control,
    metric: item.metric, unit: item.unit, baseline: item.baseline, target: item.target,
    direction: item.direction, tolerance: item.tolerance, sampleCount: item.sampleCount,
    acceptanceCriteria: item.acceptanceCriteria, evidenceIds: item.evidenceIds
  };
}

function requiredText(value, label, max = 1000) {
  if (typeof value !== "string" || !value.trim() || value.length > max) throw new Error(label + " is missing or invalid.");
  return value.trim();
}

function validId(value, label) {
  if (typeof value !== "string" || !ID.test(value)) throw new Error(label + " must be a lowercase slug.");
  return value;
}

function validTime(value, label) {
  if (typeof value !== "string" || !Number.isFinite(Date.parse(value))) throw new Error(label + " must be a valid ISO timestamp.");
  return value;
}

function validEvidenceRefs(run, refs, label = "Evidence") {
  if (!Array.isArray(refs) || refs.length < 1 || refs.length > 12) throw new Error(label + " must reference 1–12 evidence items.");
  const known = new Set(run.evidence.map(item => item.id));
  const unique = [...new Set(refs)];
  if (unique.length !== refs.length || unique.some(ref => !known.has(ref))) throw new Error(label + " contains a duplicate or unknown evidence reference.");
  return unique;
}

function validObservationRefs(run, refs) {
  if (!Array.isArray(refs) || refs.length < 1 || refs.length > 12) throw new Error("A hypothesis must cite 1–12 observations.");
  const known = new Set(run.observations.map(item => item.id));
  const unique = [...new Set(refs)];
  if (unique.length !== refs.length || unique.some(ref => !known.has(ref))) throw new Error("A hypothesis contains a duplicate or unknown observation reference.");
  return unique;
}

function assertStage(run, expected) {
  if (!run || run.schemaVersion !== 1 || run.stage !== expected || run.completed) {
    throw new Error("EIRP operation requires an active run in the " + expected + " stage.");
  }
}

function appendEvent(run, type, actor, at, details) {
  const next = clone(run);
  const event = {
    revision: next.revision + 1,
    type,
    actor: requiredText(actor, "Event actor", 128),
    at: validTime(at, "Event time"),
    details: clone(details),
    detailsHash: hash(details),
    previousHash: next.auditHeadHash || ZERO_HASH
  };
  event.hash = hash(event);
  next.events.push(event);
  next.revision = event.revision;
  next.auditHeadHash = event.hash;
  next.updatedAt = at;
  return next;
}

function withItem(run, collection, item, eventType, actor, at) {
  const next = clone(run);
  next[collection].push(item);
  return appendEvent(next, eventType, actor, at, item);
}

export function createEvolutionaryResearchRun({
  runId, missionId, objective, ownerId, constraints = [], createdAt = new Date().toISOString()
} = {}) {
  const id = validId(runId, "Research run ID");
  const mission = validId(missionId, "Mission ID");
  const owner = requiredText(ownerId, "Owner ID", 128);
  if (!Array.isArray(constraints) || constraints.length > 20) throw new Error("Research constraints must be an array of at most 20 items.");
  const cleanConstraints = constraints.map((item, index) => requiredText(item, "Constraint " + (index + 1), 300));
  const at = validTime(createdAt, "Creation time");
  const run = {
    schemaVersion: 1,
    runId: id,
    missionId: mission,
    objective: requiredText(objective, "Research objective", 1200),
    ownerId: owner,
    constraints: cleanConstraints,
    stage: "learn",
    completed: false,
    revision: 0,
    createdAt: at,
    updatedAt: at,
    evidence: [],
    observations: [],
    hypotheses: [],
    inventions: [],
    experiments: [],
    validation: null,
    evolutionDecision: null,
    events: [],
    auditHeadHash: ZERO_HASH
  };
  return appendEvent(run, "run_created", owner, at, {
    runId: id, missionId: mission, objective: run.objective, constraints: cleanConstraints, stage: "learn"
  });
}

export function recordResearchEvidence(run, {
  id, kind, sourceRef, summary, sha256, observedAt
} = {}, { actor, at = new Date().toISOString() } = {}) {
  assertStage(run, "learn");
  const evidenceId = validId(id, "Evidence ID");
  if (!EVIDENCE_KINDS.has(kind)) throw new Error("Unsupported evidence kind.");
  if (!SHA256.test(sha256 || "")) throw new Error("Evidence must include a SHA-256 content fingerprint.");
  if (run.evidence.length >= 12) throw new Error("A research run is limited to 12 evidence records.");
  if (run.evidence.some(item => item.id === evidenceId)) throw new Error("Evidence IDs must be unique within a research run.");
  const item = {
    id: evidenceId,
    kind,
    sourceRef: requiredText(sourceRef, "Evidence source reference", 500),
    summary: requiredText(summary, "Evidence summary", 1200),
    sha256,
    observedAt: validTime(observedAt, "Evidence observation time")
  };
  return withItem(run, "evidence", item, "evidence_recorded", actor, at);
}

export function recordResearchObservation(run, {
  id, statement, evidenceIds, confidence = "medium"
} = {}, { actor, at = new Date().toISOString() } = {}) {
  assertStage(run, "understand");
  const observationId = validId(id, "Observation ID");
  if (run.observations.length >= 20) throw new Error("A research run is limited to 20 observations.");
  if (run.observations.some(item => item.id === observationId)) throw new Error("Observation IDs must be unique.");
  if (!["low", "medium", "high"].includes(confidence)) throw new Error("Observation confidence must be low, medium or high.");
  const item = {
    id: observationId,
    statement: requiredText(statement, "Observation", 700),
    evidenceIds: validEvidenceRefs(run, evidenceIds, "Observation"),
    confidence
  };
  return withItem(run, "observations", item, "observation_recorded", actor, at);
}

export function recordResearchHypothesis(run, {
  id, claim, rationale, prediction, metric, unit, baseline, target,
  direction, observationIds, evidenceIds, confidence = "low"
} = {}, { actor, at = new Date().toISOString() } = {}) {
  assertStage(run, "predict");
  const hypothesisId = validId(id, "Hypothesis ID");
  if (run.hypotheses.length >= 20) throw new Error("A research run is limited to 20 hypotheses.");
  if (run.hypotheses.some(item => item.id === hypothesisId)) throw new Error("Hypothesis IDs must be unique.");
  if (!DIRECTIONS.has(direction)) throw new Error("Hypothesis direction must be increase, decrease or maintain.");
  if (!["low", "medium", "high"].includes(confidence)) throw new Error("Hypothesis confidence must be low, medium or high.");
  if (!Number.isFinite(baseline) || !Number.isFinite(target)) throw new Error("Hypotheses require numeric baseline and target values.");
  if (direction === "increase" && target <= baseline) throw new Error("An increase prediction must target a value above baseline.");
  if (direction === "decrease" && target >= baseline) throw new Error("A decrease prediction must target a value below baseline.");
  if (direction === "maintain" && target !== baseline) throw new Error("A maintain prediction must target the baseline value.");
  const item = {
    id: hypothesisId,
    claim: requiredText(claim, "Hypothesis claim", 500),
    rationale: requiredText(rationale, "Hypothesis rationale", 700),
    prediction: requiredText(prediction, "Measurable prediction", 500),
    metric: requiredText(metric, "Prediction metric", 180),
    unit: requiredText(unit, "Prediction unit", 40),
    baseline,
    target,
    direction,
    observationIds: validObservationRefs(run, observationIds),
    evidenceIds: validEvidenceRefs(run, evidenceIds, "Hypothesis"),
    confidence
  };
  return withItem(run, "hypotheses", item, "hypothesis_recorded", actor, at);
}

export function recordResearchInvention(run, {
  id, hypothesisId, title, principle, implementation, acceptanceCriteria, risks, evidenceIds
} = {}, { actor, at = new Date().toISOString() } = {}) {
  assertStage(run, "invent");
  const inventionId = validId(id, "Invention ID");
  if (run.inventions.length >= 20) throw new Error("A research run is limited to 20 inventions.");
  if (run.inventions.some(item => item.id === inventionId)) throw new Error("Invention IDs must be unique.");
  if (!run.hypotheses.some(item => item.id === hypothesisId)) throw new Error("An invention must be linked to a hypothesis in this run.");
  if (!Array.isArray(acceptanceCriteria) || acceptanceCriteria.length < 1 || acceptanceCriteria.length > 8) {
    throw new Error("An invention needs 1–8 measurable acceptance criteria.");
  }
  if (!Array.isArray(risks) || risks.length > 8) throw new Error("Invention risks must contain at most eight items.");
  const item = {
    id: inventionId,
    hypothesisId,
    title: requiredText(title, "Invention title", 180),
    principle: requiredText(principle, "Original design principle", 500),
    implementation: requiredText(implementation, "Implementation proposal", 1200),
    acceptanceCriteria: acceptanceCriteria.map((value, index) => requiredText(value, "Acceptance criterion " + (index + 1), 300)),
    risks: risks.map((value, index) => requiredText(value, "Risk " + (index + 1), 300)),
    evidenceIds: validEvidenceRefs(run, evidenceIds, "Invention")
  };
  return withItem(run, "inventions", item, "invention_recorded", actor, at);
}

export function proposeResearchExperiment(run, {
  id, inventionId, change, control, metric, unit, baseline, target,
  direction, tolerance = 0, sampleCount = 1, acceptanceCriteria, evidenceIds
} = {}, { actor, at = new Date().toISOString() } = {}) {
  assertStage(run, "experiment");
  const experimentId = validId(id, "Experiment ID");
  if (run.experiments.length >= 20) throw new Error("A research run is limited to 20 experiments.");
  if (run.experiments.some(item => item.id === experimentId)) throw new Error("Experiment IDs must be unique.");
  const invention = run.inventions.find(item => item.id === inventionId);
  if (!invention) throw new Error("Experiment must be linked to an invention in this run.");
  const hypothesis = run.hypotheses.find(item => item.id === invention.hypothesisId);
  if (!hypothesis) throw new Error("Experiment must be linked to the invention\u2019s supporting hypothesis.");
  if (!DIRECTIONS.has(direction)) throw new Error("Experiment direction must be increase, decrease or maintain.");
  if (![baseline, target, tolerance].every(Number.isFinite) || tolerance < 0) throw new Error("Experiment metric values and tolerance must be finite and non-negative where applicable.");
  if (metric !== hypothesis.metric || unit !== hypothesis.unit || direction !== hypothesis.direction || baseline !== hypothesis.baseline || target !== hypothesis.target) {
    throw new Error("Experiment metric, unit, direction, baseline and target must match the supporting hypothesis.");
  }
  if (direction === "increase" && target <= baseline) throw new Error("An increase experiment must target a value above baseline.");
  if (direction === "decrease" && target >= baseline) throw new Error("A decrease experiment must target a value below baseline.");
  if (direction === "maintain" && Math.abs(target - baseline) > tolerance) throw new Error("A maintain experiment target must remain within its tolerance of baseline.");
  if (!Number.isInteger(sampleCount) || sampleCount < 1 || sampleCount > 100) throw new Error("Experiment sample count must be between 1 and 100.");
  if (!Array.isArray(acceptanceCriteria) || acceptanceCriteria.length < 1 || acceptanceCriteria.length > 8) throw new Error("An experiment needs 1–8 acceptance criteria.");
  const item = {
    id: experimentId,
    inventionId,
    change: requiredText(change, "Experiment change", 1000),
    control: requiredText(control, "Control condition", 600),
    metric: requiredText(metric, "Experiment metric", 180),
    unit: requiredText(unit, "Experiment unit", 40),
    baseline,
    target,
    direction,
    tolerance,
    sampleCount,
    acceptanceCriteria: acceptanceCriteria.map((value, index) => requiredText(value, "Experiment acceptance criterion " + (index + 1), 300)),
    evidenceIds: validEvidenceRefs(run, evidenceIds, "Experiment"),
    experimentHash: "",
    approval: null,
    result: null
  };
  item.experimentHash = hash(experimentProposalPayload(item));
  return withItem(run, "experiments", item, "experiment_proposed", actor, at);
}

export function approveResearchExperiment(run, {
  experimentId, approvedBy, experimentHash, expiresAt, nowMs = Date.now()
} = {}, { actor = approvedBy, at = new Date().toISOString() } = {}) {
  assertStage(run, "experiment");
  const next = clone(run);
  const experiment = next.experiments.find(item => item.id === experimentId);
  if (!experiment) throw new Error("The requested experiment does not exist.");
  if (approvedBy !== run.ownerId || actor !== run.ownerId) throw new Error("Only the mission owner may authorize an experiment.");
  if (experimentHash !== experiment.experimentHash) throw new Error("Approval must bind to the exact experiment proposal hash.");
  if (experiment.result || (experiment.approval && (experiment.approval.consumed || experiment.approval.expiresAt > nowMs))) {
    throw new Error("An active or consumed experiment approval cannot be replaced or reused; only an expired, unused approval may be renewed.");
  }
  if (!Number.isFinite(expiresAt) || expiresAt <= nowMs || expiresAt > nowMs + 15 * 60_000) {
    throw new Error("Experiment approval must expire within 15 minutes.");
  }
  experiment.approval = { approvedBy, experimentHash, expiresAt, consumed: false };
  return appendEvent(next, "experiment_approved", actor, at, {
    experimentId, experimentHash, expiresAt
  });
}

export function recordResearchExperimentResult(run, {
  experimentId, observedValue, unit, evidence
} = {}, { actor, at = new Date().toISOString(), nowMs = Date.now() } = {}) {
  assertStage(run, "experiment");
  const next = clone(run);
  const experiment = next.experiments.find(item => item.id === experimentId);
  if (!experiment) throw new Error("The requested experiment does not exist.");
  if (!experiment.approval || experiment.approval.consumed || experiment.approval.expiresAt <= nowMs) {
    throw new Error("A current, unused owner approval is required before recording an experiment execution.");
  }
  if (unit !== experiment.unit || !Number.isFinite(observedValue)) throw new Error("The measured result must match the experiment metric unit and be numeric.");
  if (!evidence || !SHA256.test(evidence.sha256 || "")) throw new Error("An experiment result needs a SHA-256 fingerprint for its validation evidence.");
  const resultEvidence = {
    sourceRef: requiredText(evidence.sourceRef, "Result evidence source", 500),
    summary: requiredText(evidence.summary, "Result evidence summary", 1000),
    sha256: evidence.sha256,
    observedAt: validTime(evidence.observedAt, "Result evidence time")
  };
  const passed = experiment.direction === "increase"
    ? observedValue >= experiment.target
    : experiment.direction === "decrease"
      ? observedValue <= experiment.target
      : Math.abs(observedValue - experiment.baseline) <= experiment.tolerance;
  experiment.result = {
    observedValue,
    unit,
    passed,
    evidence: resultEvidence,
    completedAt: validTime(at, "Experiment completion time")
  };
  experiment.approval.consumed = true;
  return appendEvent(next, "experiment_result_recorded", actor, at, {
    experimentId, experimentHash: experiment.experimentHash, observedValue, unit, passed, evidenceHash: evidence.sha256
  });
}

export function advanceEvolutionaryResearchStage(run, {
  to, actor, at = new Date().toISOString()
} = {}) {
  if (!run || run.schemaVersion !== 1 || run.completed) throw new Error("An active EIRP research run is required.");
  const currentIndex = EIRP_STAGES.indexOf(run.stage);
  if (currentIndex < 0 || EIRP_STAGES[currentIndex + 1] !== to) throw new Error("EIRP stages must advance exactly one step in the prescribed order.");
  const requirements = {
    learn: run.evidence.length > 0,
    understand: run.observations.length > 0,
    predict: run.hypotheses.length > 0,
    invent: run.inventions.length > 0,
    experiment: run.experiments.length > 0 && run.experiments.every(item => item.result),
    validate: Boolean(run.validation)
  };
  if (!requirements[run.stage]) throw new Error("The " + run.stage + " stage is incomplete; required evidence or artifacts are missing.");
  const next = clone(run);
  next.stage = to;
  if (to === "evolve") next.completed = false;
  return appendEvent(next, "stage_advanced", actor, at, { from: run.stage, to });
}

export function recordEvolutionValidation(run, {
  summary, evidenceHashes, criteriaResults
} = {}, { actor, at = new Date().toISOString() } = {}) {
  assertStage(run, "validate");
  if (!run.experiments.length || run.experiments.some(item => !item.result)) {
    throw new Error("Validation requires a recorded result for every proposed experiment.");
  }
  if (!Array.isArray(evidenceHashes) || evidenceHashes.length < 1 || evidenceHashes.length > 24 || evidenceHashes.some(value => !SHA256.test(value || ""))) {
    throw new Error("Validation requires 1–24 SHA-256 evidence fingerprints.");
  }
  if (!Array.isArray(criteriaResults) || criteriaResults.length !== run.experiments.length) {
    throw new Error("Validation must report every experiment acceptance criterion.");
  }
  const criteriaEvidenceHashes = [];
  for (const experiment of run.experiments) {
    const result = criteriaResults.find(item => item?.experimentId === experiment.id);
    if (!result || !Array.isArray(result.checks) || result.checks.length !== experiment.acceptanceCriteria.length) {
      throw new Error("Validation must include one explicit check for each experiment acceptance criterion.");
    }
    const indices = new Set();
    for (const check of result.checks) {
      if (!Number.isInteger(check.index) || check.index !== indices.size || check.index >= experiment.acceptanceCriteria.length ||
          indices.has(check.index) || typeof check.passed !== "boolean" || !SHA256.test(check.evidenceSha256 || "")) {
        throw new Error("Each acceptance-criterion check needs a unique index, boolean outcome and evidence fingerprint.");
      }
      indices.add(check.index);
      criteriaEvidenceHashes.push(check.evidenceSha256);
    }
    if (indices.size !== experiment.acceptanceCriteria.length) throw new Error("Validation is missing an acceptance-criterion check.");
  }
  const requiredHashes = [
    ...run.experiments.map(item => item.result.evidence.sha256),
    ...criteriaEvidenceHashes
  ];
  if (requiredHashes.some(value => !evidenceHashes.includes(value))) throw new Error("Validation must include every experiment-result and acceptance-criterion evidence fingerprint.");
  const passed = run.experiments.every(item => item.result.passed) &&
    criteriaResults.every(item => item.checks.every(check => check.passed));
  const validation = {
    summary: requiredText(summary, "Validation summary", 1000),
    passed,
    evidenceHashes: [...new Set(evidenceHashes)],
    criteriaResults: clone(criteriaResults),
    experimentHashes: run.experiments.map(item => item.experimentHash)
  };
  const next = clone(run);
  next.validation = validation;
  return appendEvent(next, "validation_recorded", actor, at, validation);
}

export function recordEvolutionDecision(run, {
  decision, reason, nextHypothesisId = null
} = {}, { actor, at = new Date().toISOString() } = {}) {
  assertStage(run, "evolve");
  if (actor !== run.ownerId) throw new Error("Only the mission owner may record the final evolution decision.");
  if (!DECISIONS.has(decision)) throw new Error("Unsupported evolution decision.");
  if (!run.validation) throw new Error("A recorded validation outcome is required before evolution.");
  if (decision === "adopt" && !run.validation.passed) throw new Error("An unvalidated or failed change cannot be adopted.");
  if (decision === "iterate" && nextHypothesisId !== null && !run.hypotheses.some(item => item.id === nextHypothesisId)) {
    throw new Error("An iteration must reference a hypothesis from this research run.");
  }
  const evolutionDecision = {
    decision,
    reason: requiredText(reason, "Evolution decision reason", 800),
    nextHypothesisId,
    basedOnValidationHash: hash(run.validation)
  };
  const next = clone(run);
  next.evolutionDecision = evolutionDecision;
  next.completed = true;
  return appendEvent(next, "evolution_decided", actor, at, evolutionDecision);
}

export function recommendEvolutionDecision(run) {
  if (!run || run.stage !== "evolve" || !run.validation) throw new Error("Evolution recommendations require a validated run in the evolve stage.");
  return run.validation.passed
    ? { recommendation: "adopt", rationale: "All recorded experiment acceptance targets passed; owner approval is still required." }
    : { recommendation: "iterate", rationale: "At least one recorded experiment missed its acceptance target; revise the hypothesis or experiment." };
}

/**
 * Produces a deterministic, read-only mission dossier for dashboards and workers.
 * The complete source snapshot is integrity-checked before any summary is exposed.
 */
export function summarizeEvolutionaryResearchRun(run) {
  assertEvolutionaryResearchIntegrity(run);
  const stageIndex = EIRP_STAGES.indexOf(run.stage);
  const experiments = run.experiments;
  const counts = {
    evidence: run.evidence.length,
    observations: run.observations.length,
    hypotheses: run.hypotheses.length,
    inventions: run.inventions.length,
    experiments: experiments.length,
    approvedExperiments: experiments.filter(item => Boolean(item.approval)).length,
    executableApprovals: experiments.filter(item => Boolean(item.approval && !item.approval.consumed && !item.result)).length,
    recordedResults: experiments.filter(item => Boolean(item.result)).length,
    passedExperiments: experiments.filter(item => Boolean(item.result?.passed)).length,
    failedExperiments: experiments.filter(item => Boolean(item.result && !item.result.passed)).length
  };
  let nextAction = null;
  switch (run.stage) {
    case "learn":
      nextAction = counts.evidence ? "advance_to_understand" : "record_evidence";
      break;
    case "understand":
      nextAction = counts.observations ? "advance_to_predict" : "record_observations";
      break;
    case "predict":
      nextAction = counts.hypotheses ? "advance_to_invent" : "record_hypotheses";
      break;
    case "invent":
      nextAction = counts.inventions ? "advance_to_experiment" : "record_inventions";
      break;
    case "experiment":
      if (!counts.experiments) nextAction = "propose_experiments";
      else if (counts.recordedResults < counts.experiments) nextAction = counts.executableApprovals ? "record_approved_experiment_results" : "obtain_owner_experiment_approval";
      else nextAction = "advance_to_validate";
      break;
    case "validate":
      nextAction = run.validation ? "advance_to_evolve" : "record_validation";
      break;
    case "evolve":
      nextAction = run.evolutionDecision ? "completed" : "obtain_owner_evolution_decision";
      break;
  }
  return {
    schemaVersion: 1,
    runId: run.runId,
    missionId: run.missionId,
    ownerId: run.ownerId,
    objective: run.objective,
    stage: run.stage,
    completed: run.completed,
    progress: {
      completedStages: run.completed ? EIRP_STAGES.length : stageIndex,
      totalStages: EIRP_STAGES.length,
      percent: run.completed ? 100 : Math.round(stageIndex / EIRP_STAGES.length * 100),
      nextStage: EIRP_STAGES[stageIndex + 1] || null
    },
    counts,
    validation: run.validation ? {
      passed: run.validation.passed,
      experimentCount: run.experiments.length,
      evidenceHashCount: run.validation.evidenceHashes.length
    } : null,
    evolutionDecision: run.evolutionDecision ? {
      decision: run.evolutionDecision.decision,
      reason: run.evolutionDecision.reason,
      nextHypothesisId: run.evolutionDecision.nextHypothesisId
    } : null,
    nextAction,
    revision: run.revision,
    auditHeadHash: run.auditHeadHash
  };
}

export function assertEvolutionaryResearchIntegrity(run) {
  if (!run || run.schemaVersion !== 1 || !Array.isArray(run.events) || !Array.isArray(run.evidence)) {
    throw new Error("Invalid EIRP research run snapshot.");
  }
  if (!EIRP_STAGES.includes(run.stage)) throw new Error("EIRP research stage is invalid.");
  let previousHash = ZERO_HASH;
  let revision = 0;
  let expectedStage = "learn";
  for (const event of run.events) {
    revision += 1;
    if (event.revision !== revision || event.previousHash !== previousHash) throw new Error("EIRP audit history is discontinuous.");
    if (hash(event.details) !== event.detailsHash) throw new Error("EIRP audit event details no longer match their fingerprint.");
    if (event.type === "stage_advanced") {
      const nextStage = EIRP_STAGES[EIRP_STAGES.indexOf(expectedStage) + 1];
      if (event.details?.from !== expectedStage || event.details?.to !== nextStage) throw new Error("EIRP stage history is out of order.");
      expectedStage = nextStage;
    }
    const { hash: eventHash, ...core } = event;
    if (!SHA256.test(eventHash || "") || hash(core) !== eventHash) throw new Error("EIRP audit event fingerprint is invalid.");
    previousHash = eventHash;
  }
  if (run.stage !== expectedStage) throw new Error("EIRP current stage does not match its append-only stage history.");
  if (run.revision !== revision || run.auditHeadHash !== previousHash) throw new Error("EIRP audit head does not match its event history.");
  const creation = run.events[0];
  if (!creation || creation.type !== "run_created" || creation.details?.runId !== run.runId ||
      creation.details?.missionId !== run.missionId || creation.details?.objective !== run.objective) {
    throw new Error("EIRP creation event does not match the current mission identity.");
  }
  const matchingEvent = (type, predicate) => run.events.some(event => event.type === type && predicate(event.details));
  for (const item of run.evidence) {
    if (!matchingEvent("evidence_recorded", details => stable(details) === stable(item))) throw new Error("An evidence record is detached from its audit event.");
  }
  for (const item of run.observations) {
    if (!matchingEvent("observation_recorded", details => stable(details) === stable(item))) throw new Error("An observation is detached from its audit event.");
  }
  for (const item of run.hypotheses) {
    if (!matchingEvent("hypothesis_recorded", details => stable(details) === stable(item))) throw new Error("A hypothesis is detached from its audit event.");
  }
  for (const item of run.inventions) {
    if (!matchingEvent("invention_recorded", details => stable(details) === stable(item))) throw new Error("An invention is detached from its audit event.");
  }
  if (run.validation && !matchingEvent("validation_recorded", details => stable(details) === stable(run.validation))) {
    throw new Error("Validation is detached from its audit event.");
  }
  if (run.evolutionDecision && !matchingEvent("evolution_decided", details => stable(details) === stable(run.evolutionDecision))) {
    throw new Error("The evolution decision is detached from its owner decision event.");
  }
  const evidenceIds = new Set(run.evidence.map(item => item.id));
  for (const collection of [run.observations, run.hypotheses, run.inventions, run.experiments]) {
    for (const item of collection) {
      if (!Array.isArray(item.evidenceIds) || item.evidenceIds.some(id => !evidenceIds.has(id))) throw new Error("A research artifact references missing evidence.");
    }
  }
  for (const hypothesis of run.hypotheses) {
    if (!Array.isArray(hypothesis.observationIds) || hypothesis.observationIds.some(id => !run.observations.some(item => item.id === id))) {
      throw new Error("A hypothesis is detached from its supporting observations.");
    }
  }
  for (const invention of run.inventions) {
    if (!run.hypotheses.some(item => item.id === invention.hypothesisId)) throw new Error("An invention is detached from its supporting hypothesis.");
  }
  for (const experiment of run.experiments) {
    const invention = run.inventions.find(item => item.id === experiment.inventionId);
    const hypothesis = run.hypotheses.find(item => item.id === invention?.hypothesisId);
    if (!hypothesis || experiment.metric !== hypothesis.metric || experiment.unit !== hypothesis.unit ||
        experiment.direction !== hypothesis.direction || experiment.baseline !== hypothesis.baseline || experiment.target !== hypothesis.target) {
      throw new Error("An experiment no longer matches its supporting hypothesis.");
    }
  }
  for (const item of run.experiments) {
    if (!run.inventions.some(invention => invention.id === item.inventionId)) throw new Error("An experiment is detached from its invention.");
    const expected = hash(experimentProposalPayload(item));
    if (item.experimentHash !== expected) throw new Error("An experiment proposal no longer matches its immutable fingerprint.");
    if (!matchingEvent("experiment_proposed", details => details?.experimentHash === item.experimentHash &&
        stable(experimentProposalPayload(details)) === stable(experimentProposalPayload(item)))) {
      throw new Error("An experiment proposal is detached from its audit event.");
    }
    if (item.approval) {
      const approvalEvents = run.events.filter(event => event.type === "experiment_approved" && event.details?.experimentId === item.id);
      const latestApproval = approvalEvents[approvalEvents.length - 1];
      if (!latestApproval || latestApproval.details?.experimentHash !== item.experimentHash ||
          latestApproval.details?.expiresAt !== item.approval.expiresAt || item.approval.approvedBy !== run.ownerId) {
        throw new Error("An experiment approval is detached from its latest owner authorization event.");
      }
      if (item.approval.approvedBy !== run.ownerId || item.approval.experimentHash !== item.experimentHash) {
        throw new Error("An experiment approval is not bound to this owner and exact proposal.");
      }
      if (item.approval.consumed !== Boolean(item.result)) {
        throw new Error("Experiment approval consumption must match its recorded result.");
      }
    }
    if (item.result && (!item.approval?.consumed || !SHA256.test(item.result.evidence?.sha256 || "") ||
        !Number.isFinite(item.result.observedValue) || item.result.unit !== item.unit ||
        !matchingEvent("experiment_result_recorded", details => details?.experimentId === item.id &&
          details?.experimentHash === item.experimentHash && details?.observedValue === item.result.observedValue &&
          details?.unit === item.result.unit && details?.passed === item.result.passed &&
          details?.evidenceHash === item.result.evidence.sha256))) {
      throw new Error("An experiment result lacks consumed owner approval, audit linkage or valid evidence provenance.");
    }
  }
  if (run.validation) {
    const requiredHashes = run.experiments.map(item => item.result?.evidence?.sha256).filter(Boolean);
    const checks = run.validation.criteriaResults || [];
    for (const experiment of run.experiments) {
      const result = checks.find(item => item.experimentId === experiment.id);
      if (!result || !Array.isArray(result.checks) || result.checks.length !== experiment.acceptanceCriteria.length ||
          result.checks.some((check, index) => check.index !== index || typeof check.passed !== "boolean" || !SHA256.test(check.evidenceSha256 || ""))) {
        throw new Error("Validation does not contain a complete, evidence-bound result for every acceptance criterion.");
      }
      requiredHashes.push(...result.checks.map(check => check.evidenceSha256));
    }
    if (requiredHashes.some(value => !run.validation.evidenceHashes?.includes(value))) throw new Error("Validation is missing experiment evidence.");
    if (run.validation.passed !== (run.experiments.every(item => item.result?.passed) && checks.every(item => item.checks.every(check => check.passed)))) {
      throw new Error("Validation outcome does not match the recorded metric and acceptance-criterion results.");
    }
    if (run.validation.experimentHashes?.some(value => !run.experiments.some(item => item.experimentHash === value))) throw new Error("Validation references an unknown experiment proposal.");
  }
  if (run.evolutionDecision && run.evolutionDecision.basedOnValidationHash !== hash(run.validation)) throw new Error("Evolution decision is detached from the validated outcome.");
  for (const item of run.evidence) {
    if (!SHA256.test(item.sha256 || "")) throw new Error("An evidence record has an invalid content fingerprint.");
  }
  if (run.completed !== Boolean(run.evolutionDecision) || (run.completed && (!run.validation || run.stage !== "evolve"))) {
    throw new Error("EIRP completion must match a validated run and its owner evolution decision.");
  }
  return true;
}

export const EIRP_ENGINE_LIMITS = Object.freeze({
  stages: EIRP_STAGES,
  maxEvidenceItems: 12,
  maxExperiments: 20,
  maxExperimentSamples: 100,
  approvalLifetimeMs: 15 * 60_000,
  automaticExecution: false,
  automaticAdoption: false
});
