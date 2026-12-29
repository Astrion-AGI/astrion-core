import test from "node:test";
import assert from "node:assert/strict";
import {
  EIRP_STAGES, createEvolutionaryResearchRun, recordResearchEvidence,
  recordResearchObservation, recordResearchHypothesis, recordResearchInvention,
  proposeResearchExperiment, approveResearchExperiment, recordResearchExperimentResult,
  advanceEvolutionaryResearchStage, recordEvolutionValidation, recordEvolutionDecision,
  recommendEvolutionDecision, summarizeEvolutionaryResearchRun, assertEvolutionaryResearchIntegrity
} from "./evolutionary-research-engine.mjs";

const NOW = Date.parse("2026-12-29T00:00:00.000Z");
const AT = new Date(NOW).toISOString();
const OWNER = "owner-astrion";
const SOURCE_HASH = "a".repeat(64);
const RESULT_HASH = "b".repeat(64);
const VALIDATION_HASH = "c".repeat(64);

function createRun() {
  return createEvolutionaryResearchRun({
    runId: "eirp-run-001",
    missionId: "spectral-gt-001",
    objective: "Improve stable frame time without reducing visual quality.",
    ownerId: OWNER,
    constraints: ["Android-first", "No paid services"],
    createdAt: AT
  });
}

function throughExperimentStage(run = createRun()) {
  run = recordResearchEvidence(run, {
    id: "source-001",
    kind: "internal_artifact",
    sourceRef: "github://Astrion-AGI/astrion-core/commit/abc123",
    summary: "Baseline rendering benchmark and reproducible capture.",
    sha256: SOURCE_HASH,
    observedAt: AT
  }, { actor: "evo-researcher", at: AT });
  run = advanceEvolutionaryResearchStage(run, { to: "understand", actor: "evo-researcher", at: AT });
  run = recordResearchObservation(run, {
    id: "observation-001",
    statement: "The current scene spends measurable time in repeated material setup.",
    evidenceIds: ["source-001"],
    confidence: "medium"
  }, { actor: "evo-researcher", at: AT });
  run = advanceEvolutionaryResearchStage(run, { to: "predict", actor: "evo-researcher", at: AT });
  run = recordResearchHypothesis(run, {
    id: "hypothesis-001",
    claim: "Caching shared materials reduces CPU frame time.",
    rationale: "Repeated setup work can be reused across compatible instances.",
    prediction: "Median CPU frame time falls from 16 ms to 14 ms or less.",
    metric: "median_cpu_frame_time",
    unit: "ms",
    baseline: 16,
    target: 14,
    direction: "decrease",
    observationIds: ["observation-001"],
    evidenceIds: ["source-001"],
    confidence: "medium"
  }, { actor: "evo-researcher", at: AT });
  run = advanceEvolutionaryResearchStage(run, { to: "invent", actor: "evo-researcher", at: AT });
  run = recordResearchInvention(run, {
    id: "invention-001",
    hypothesisId: "hypothesis-001",
    title: "Shared material cache",
    principle: "Reuse equivalent immutable materials rather than recreating them per instance.",
    implementation: "Add a keyed material cache with explicit ownership and bounded lifetime.",
    acceptanceCriteria: ["No visual regression in reference captures", "Median CPU frame time improves"],
    risks: ["Incorrect cache keys could share incompatible settings"],
    evidenceIds: ["source-001"]
  }, { actor: "evo-engineer", at: AT });
  run = advanceEvolutionaryResearchStage(run, { to: "experiment", actor: "evo-researcher", at: AT });
  return run;
}

function proposeAndApprove(run, expiresAt = NOW + 10 * 60_000) {
  run = proposeResearchExperiment(run, {
    id: "experiment-001",
    inventionId: "invention-001",
    change: "Enable the shared material cache for the benchmark scene.",
    control: "Run the same scene and workload without the cache.",
    metric: "median_cpu_frame_time",
    unit: "ms",
    baseline: 16,
    target: 14,
    direction: "decrease",
    tolerance: 0,
    sampleCount: 5,
    acceptanceCriteria: ["Median CPU frame time is at most 14 ms", "Visual capture remains equivalent"],
    evidenceIds: ["source-001"]
  }, { actor: "evo-engineer", at: AT });
  const experimentHash = run.experiments[0].experimentHash;
  run = approveResearchExperiment(run, {
    experimentId: "experiment-001",
    approvedBy: OWNER,
    experimentHash,
    expiresAt,
    nowMs: NOW
  }, { actor: OWNER, at: AT });
  return run;
}

function recordResult(run, observedValue = 13.5) {
  return recordResearchExperimentResult(run, {
    experimentId: "experiment-001",
    observedValue,
    unit: "ms",
    evidence: {
      sourceRef: "github-actions://run/123/artifact/benchmark",
      summary: "Five deterministic benchmark samples and the matching rendered comparison.",
      sha256: RESULT_HASH,
      observedAt: AT
    }
  }, { actor: "evo-validation-runner", at: AT, nowMs: NOW + 60_000 });
}

function throughValidation(run, observedValue = 13.5) {
  run = recordResult(run, observedValue);
  run = advanceEvolutionaryResearchStage(run, { to: "validate", actor: "evo-validation-runner", at: AT });
  run = recordEvolutionValidation(run, {
    summary: "All five samples met the CPU target and visual comparison remained within the declared tolerance.",
    evidenceHashes: [RESULT_HASH, VALIDATION_HASH, "d".repeat(64)],
    criteriaResults: [{
      experimentId: "experiment-001",
      checks: [
        { index: 0, passed: true, evidenceSha256: VALIDATION_HASH },
        { index: 1, passed: true, evidenceSha256: "d".repeat(64) }
      ]
    }]
  }, { actor: "evo-validator", at: AT });
  run = advanceEvolutionaryResearchStage(run, { to: "evolve", actor: "evo-validator", at: AT });
  return run;
}

test("EIRP defines the mandatory seven-stage learning and improvement sequence", () => {
  assert.deepEqual(EIRP_STAGES, ["learn", "understand", "predict", "invent", "experiment", "validate", "evolve"]);
});

test("a complete evidence-bound EIRP run reaches an owner-approved evolution decision", () => {
  let run = throughExperimentStage();
  run = proposeAndApprove(run);
  run = throughValidation(run);
  assert.deepEqual(recommendEvolutionDecision(run), {
    recommendation: "adopt",
    rationale: "All recorded experiment acceptance targets passed; owner approval is still required."
  });
  run = recordEvolutionDecision(run, {
    decision: "adopt",
    reason: "The controlled result passed the declared metric and visual acceptance criteria."
  }, { actor: OWNER, at: AT });
  assert.equal(run.completed, true);
  assert.equal(run.stage, "evolve");
  assert.equal(run.evolutionDecision.decision, "adopt");
  assert.equal(assertEvolutionaryResearchIntegrity(run), true);
});

test("a failed experiment cannot be adopted and instead recommends iteration", () => {
  let run = throughExperimentStage();
  run = proposeAndApprove(run);
  run = throughValidation(run, 15.5);
  assert.equal(run.validation.passed, false);
  assert.equal(recommendEvolutionDecision(run).recommendation, "iterate");
  assert.throws(() => recordEvolutionDecision(run, {
    decision: "adopt",
    reason: "Attempt to adopt a failed result."
  }, { actor: OWNER, at: AT }), /cannot be adopted/);
  run = recordEvolutionDecision(run, {
    decision: "iterate",
    reason: "The CPU target was missed; refine the cache key and repeat the controlled comparison.",
    nextHypothesisId: "hypothesis-001"
  }, { actor: OWNER, at: AT });
  assert.equal(run.evolutionDecision.decision, "iterate");
  assert.equal(assertEvolutionaryResearchIntegrity(run), true);
});

test("every experiment acceptance criterion needs its own evidence-bound validation result", () => {
  let run = throughExperimentStage();
  run = proposeAndApprove(run);
  run = recordResult(run);
  run = advanceEvolutionaryResearchStage(run, { to: "validate", actor: "evo-validator", at: AT });
  assert.throws(() => recordEvolutionValidation(run, {
    summary: "Incomplete validation.",
    evidenceHashes: [RESULT_HASH, VALIDATION_HASH],
    criteriaResults: [{
      experimentId: "experiment-001",
      checks: [{ index: 0, passed: true, evidenceSha256: VALIDATION_HASH }]
    }]
  }, { actor: "evo-validator", at: AT }), /one explicit check for each/);
  run = recordEvolutionValidation(run, {
    summary: "The performance target passed, but the visual equivalence criterion failed.",
    evidenceHashes: [RESULT_HASH, VALIDATION_HASH, "d".repeat(64)],
    criteriaResults: [{
      experimentId: "experiment-001",
      checks: [
        { index: 0, passed: true, evidenceSha256: VALIDATION_HASH },
        { index: 1, passed: false, evidenceSha256: "d".repeat(64) }
      ]
    }]
  }, { actor: "evo-validator", at: AT });
  assert.equal(run.validation.passed, false);
  run = advanceEvolutionaryResearchStage(run, { to: "evolve", actor: "evo-validator", at: AT });
  assert.equal(recommendEvolutionDecision(run).recommendation, "iterate");
  assert.throws(() => recordEvolutionDecision(run, {
    decision: "adopt", reason: "Attempt to adopt despite a failed acceptance criterion."
  }, { actor: OWNER, at: AT }), /cannot be adopted/);
  assert.equal(assertEvolutionaryResearchIntegrity(run), true);
});

test("stages cannot be skipped and evidence is required before understanding", () => {
  const run = createRun();
  assert.throws(() => advanceEvolutionaryResearchStage(run, {
    to: "predict", actor: OWNER, at: AT
  }), /exactly one step/);
  assert.throws(() => advanceEvolutionaryResearchStage(run, {
    to: "understand", actor: OWNER, at: AT
  }), /incomplete/);
});

test("observations and hypotheses cannot cite unknown evidence", () => {
  let run = createRun();
  run = recordResearchEvidence(run, {
    id: "source-001", kind: "external_source", sourceRef: "https://example.org/research",
    summary: "Public reference evidence.", sha256: SOURCE_HASH, observedAt: AT
  }, { actor: OWNER, at: AT });
  run = advanceEvolutionaryResearchStage(run, { to: "understand", actor: OWNER, at: AT });
  assert.throws(() => recordResearchObservation(run, {
    id: "observation-001", statement: "Unsupported observation.", evidenceIds: ["missing-source"]
  }, { actor: OWNER, at: AT }), /unknown evidence/);
});

test("hypotheses must be grounded in observations from the understanding stage", () => {
  let run = createRun();
  run = recordResearchEvidence(run, {
    id: "source-001", kind: "external_source", sourceRef: "https://example.org/reference",
    summary: "Reference material.", sha256: SOURCE_HASH, observedAt: AT
  }, { actor: OWNER, at: AT });
  run = advanceEvolutionaryResearchStage(run, { to: "understand", actor: OWNER, at: AT });
  run = recordResearchObservation(run, {
    id: "observation-001", statement: "A measurable baseline exists.", evidenceIds: ["source-001"]
  }, { actor: OWNER, at: AT });
  run = advanceEvolutionaryResearchStage(run, { to: "predict", actor: OWNER, at: AT });
  assert.throws(() => recordResearchHypothesis(run, {
    id: "hypothesis-001", claim: "Unsupported", rationale: "No observed basis.",
    prediction: "A measurable change occurs.", metric: "fps", unit: "fps",
    baseline: 60, target: 65, direction: "increase",
    observationIds: ["unknown-observation"], evidenceIds: ["source-001"]
  }, { actor: OWNER, at: AT }), /unknown observation reference/);
});

test("experiments must test the metric and target of their supporting hypothesis", () => {
  const run = throughExperimentStage();
  assert.throws(() => proposeResearchExperiment(run, {
    id: "experiment-wrong-metric", inventionId: "invention-001",
    change: "Change a setting.", control: "Keep the existing setting.",
    metric: "gpu_temperature", unit: "C", baseline: 16, target: 14,
    direction: "decrease", sampleCount: 3,
    acceptanceCriteria: ["Temperature remains below target."], evidenceIds: ["source-001"]
  }, { actor: OWNER, at: AT }), /must match the supporting hypothesis/);
});

test("experiment authorization is owner-only, hash-bound, short-lived and one-time", () => {
  let run = throughExperimentStage();
  run = proposeAndApprove(run);
  const experimentHash = run.experiments[0].experimentHash;
  assert.throws(() => approveResearchExperiment(run, {
    experimentId: "experiment-001", approvedBy: "other-owner",
    experimentHash, expiresAt: NOW + 60_000, nowMs: NOW
  }, { actor: "other-owner", at: AT }), /Only the mission owner/);
  assert.throws(() => recordResearchExperimentResult(run, {
    experimentId: "experiment-001", observedValue: 13, unit: "ms",
    evidence: { sourceRef: "ci://run", summary: "Result", sha256: RESULT_HASH, observedAt: AT }
  }, { actor: "runner", at: AT, nowMs: NOW + 11 * 60_000 }), /current, unused owner approval/);
  assert.throws(() => approveResearchExperiment(run, {
    experimentId: "experiment-001", approvedBy: OWNER,
    experimentHash: "f".repeat(64), expiresAt: NOW + 60_000, nowMs: NOW
  }, { actor: OWNER, at: AT }), /exact experiment proposal hash/);
  assert.throws(() => recordResearchExperimentResult(run, {
    experimentId: "experiment-001", observedValue: 13, unit: "ms",
    evidence: { sourceRef: "ci://run", summary: "Result", sha256: RESULT_HASH, observedAt: AT }
  }, { actor: "runner", at: AT, nowMs: NOW + 11 * 60_000 }), /current, unused owner approval/);
  assert.throws(() => approveResearchExperiment(run, {
    experimentId: "experiment-001", approvedBy: OWNER,
    experimentHash, expiresAt: NOW + 12 * 60_000, nowMs: NOW + 30_000
  }, { actor: OWNER, at: AT }), /active or consumed/);
});

test("an expired unused experiment approval can be renewed, but prior approval snapshots cannot be restored", () => {
  let run = throughExperimentStage();
  run = proposeAndApprove(run, NOW + 60_000);
  const experimentHash = run.experiments[0].experimentHash;
  run = approveResearchExperiment(run, {
    experimentId: "experiment-001",
    approvedBy: OWNER,
    experimentHash,
    expiresAt: NOW + 10 * 60_000,
    nowMs: NOW + 61_000
  }, { actor: OWNER, at: AT });
  assert.equal(run.experiments[0].approval.expiresAt, NOW + 10 * 60_000);
  assert.equal(assertEvolutionaryResearchIntegrity(run), true);
  const tampered = structuredClone(run);
  tampered.experiments[0].approval.expiresAt = NOW + 60_000;
  assert.throws(() => assertEvolutionaryResearchIntegrity(tampered), /latest owner authorization event/);
  run = recordResearchExperimentResult(run, {
    experimentId: "experiment-001",
    observedValue: 13.5,
    unit: "ms",
    evidence: { sourceRef: "ci://renewed-approval", summary: "Result recorded under renewed owner approval.", sha256: RESULT_HASH, observedAt: AT }
  }, { actor: "runner", at: AT, nowMs: NOW + 62_000 });
  assert.equal(run.experiments[0].approval.consumed, true);
  assert.equal(assertEvolutionaryResearchIntegrity(run), true);
});

test("result recording requires provenance and consumes its exact approval", () => {
  let run = throughExperimentStage();
  run = proposeAndApprove(run);
  assert.throws(() => recordResearchExperimentResult(run, {
    experimentId: "experiment-001", observedValue: 13, unit: "ms",
    evidence: { sourceRef: "ci://run", summary: "Result", sha256: "not-a-hash", observedAt: AT }
  }, { actor: "runner", at: AT, nowMs: NOW + 60_000 }), /SHA-256 fingerprint/);
  run = recordResult(run);
  assert.equal(run.experiments[0].approval.consumed, true);
  assert.throws(() => recordResult(run), /current, unused owner approval/);
});

test("an invention must be linked to a hypothesis and an experiment to an invention", () => {
  let run = throughExperimentStage();
  assert.equal(run.inventions[0].hypothesisId, "hypothesis-001");
  assert.equal(run.experiments.length, 0);
});

test("audit hash-chain detects tampered event history and research artifacts", () => {
  let run = throughExperimentStage();
  run = proposeAndApprove(run);
  assert.equal(assertEvolutionaryResearchIntegrity(run), true);
  const tamperedEvent = structuredClone(run);
  tamperedEvent.events[1].actor = "attacker";
  assert.throws(() => assertEvolutionaryResearchIntegrity(tamperedEvent), /fingerprint/);
  const tamperedProposal = structuredClone(run);
  tamperedProposal.experiments[0].change = "Unreviewed change";
  assert.throws(() => assertEvolutionaryResearchIntegrity(tamperedProposal), /immutable fingerprint/);
  const tamperedStage = structuredClone(run);
  tamperedStage.stage = "validate";
  assert.throws(() => assertEvolutionaryResearchIntegrity(tamperedStage), /current stage does not match/);
});

test("only the mission owner can finalize an evolution decision", () => {
  let run = throughExperimentStage();
  run = proposeAndApprove(run);
  run = throughValidation(run);
  assert.throws(() => recordEvolutionDecision(run, {
    decision: "adopt", reason: "Not owner approved."
  }, { actor: "agent", at: AT }), /Only the mission owner/);
});

test("research dossier is deterministic, read-only and reports the next required action", () => {
  const run = createRun();
  const before = JSON.stringify(run);
  const summary = summarizeEvolutionaryResearchRun(run);
  assert.equal(summary.stage, "learn");
  assert.equal(summary.progress.percent, 0);
  assert.equal(summary.progress.nextStage, "understand");
  assert.equal(summary.nextAction, "record_evidence");
  assert.equal(summary.counts.evidence, 0);
  assert.equal(JSON.stringify(run), before);
  assert.deepEqual(summarizeEvolutionaryResearchRun(run), summary);
});

test("research dossier distinguishes owner approval, measured results and final evolution decision", () => {
  let run = throughExperimentStage();
  run = proposeResearchExperiment(run, {
    id: "experiment-001",
    inventionId: "invention-001",
    change: "Enable the shared material cache for the benchmark scene.",
    control: "Run the same scene and workload without the cache.",
    metric: "median_cpu_frame_time",
    unit: "ms",
    baseline: 16,
    target: 14,
    direction: "decrease",
    sampleCount: 5,
    acceptanceCriteria: ["Median CPU frame time is at most 14 ms", "Visual capture remains equivalent"],
    evidenceIds: ["source-001"]
  }, { actor: "evo-engineer", at: AT });
  let summary = summarizeEvolutionaryResearchRun(run);
  assert.equal(summary.nextAction, "obtain_owner_experiment_approval");
  assert.equal(summary.counts.experiments, 1);
  assert.equal(summary.counts.recordedResults, 0);
  run = proposeAndApprove(throughExperimentStage());
  summary = summarizeEvolutionaryResearchRun(run);
  assert.equal(summary.nextAction, "record_approved_experiment_results");
  assert.equal(summary.counts.executableApprovals, 1);
  run = throughValidation(run);
  summary = summarizeEvolutionaryResearchRun(run);
  assert.equal(summary.stage, "evolve");
  assert.equal(summary.progress.percent, 86);
  assert.equal(summary.validation.passed, true);
  assert.equal(summary.nextAction, "obtain_owner_evolution_decision");
  run = recordEvolutionDecision(run, {
    decision: "adopt",
    reason: "The evidence-backed experiment passed all acceptance criteria."
  }, { actor: OWNER, at: AT });
  summary = summarizeEvolutionaryResearchRun(run);
  assert.equal(summary.completed, true);
  assert.equal(summary.progress.percent, 100);
  assert.equal(summary.nextAction, "completed");
  assert.equal(summary.evolutionDecision.decision, "adopt");
});

test("research dossier refuses to summarize a tampered or detached run", () => {
  const run = createRun();
  const tampered = structuredClone(run);
  tampered.objective = "Changed after the owner request.";
  assert.throws(() => summarizeEvolutionaryResearchRun(tampered), /fingerprint|creation event/);
});
