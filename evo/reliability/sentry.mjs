import { SentryFailureMemory } from "./failure-memory.mjs";
const MAX_ITEMS = 100;
const MAX_TEXT = 4000;
const MAX_RESPONSE_TEXT = 100_000;
const TRUSTED_KINDS = new Set(["web_source", "document_source", "file_source", "database_record", "tool_result", "action_result", "artifact", "commit", "pull_request", "test_result", "ci_run", "check"]);
const EVIDENCE_OUTCOMES = new Set(["success", "failed", "failure", "cancelled", "skipped", "observed", "verified", "completed"]);

function text(value, label, max = MAX_TEXT) {
  if (typeof value !== "string" || !value.trim() || value.length > max) {
    throw new TypeError(label + " must be a non-empty string of at most " + max + " characters.");
  }
  return value.trim();
}

function normalized(value) {
  return value.toLowerCase().replace(/\s+/g, " ").trim();
}

function list(value, label) {
  if (value === undefined) return [];
  if (!Array.isArray(value) || value.length > MAX_ITEMS) throw new TypeError(label + " must be an array of at most " + MAX_ITEMS + " items.");
  return value;
}

function finding(code, severity, message, refs = []) {
  return Object.freeze({ code, severity, message, evidenceRefs: Object.freeze([...refs]) });
}

/**
 * Deterministic output/action evaluator. It checks structured claims against
 * evidence references explicitly supplied by the trusted host. It does not
 * decide whether arbitrary natural-language prose is true.
 */
export function evaluateSentry(input = {}) {
  if (!input || typeof input !== "object" || Array.isArray(input)) throw new TypeError("SENTRY input must be an object.");
  const findings = [];
  const trusted = new Map();
  for (const item of list(input.trustedEvidence, "trustedEvidence")) {
    if (!item || typeof item !== "object") throw new TypeError("Each trusted evidence item must be an object.");
    const ref = text(item.ref, "Evidence reference", 500);
    const kind = text(item.kind, "Evidence kind", 80);
    if (!TRUSTED_KINDS.has(kind)) throw new TypeError("Unsupported trusted evidence kind: " + kind);
    if (item.outcome !== undefined && !EVIDENCE_OUTCOMES.has(item.outcome)) throw new TypeError("Unsupported trusted evidence outcome: " + String(item.outcome));
    if (trusted.has(ref)) throw new Error("Duplicate trusted evidence reference: " + ref);
    trusted.set(ref, { kind, outcome: item.outcome });
  }

  if (input.responseText !== undefined) {
    text(input.responseText, "Response text", MAX_RESPONSE_TEXT);
    if (input.claimInventoryComplete !== true) {
      findings.push(finding("CLAIM_INVENTORY_UNVERIFIED", "high", "A response was supplied without confirmation that its factual claim inventory was independently extracted."));
    }
  }

  const claims = list(input.claims, "claims");
  const claimIds = new Set();
  for (const claim of claims) {
    if (!claim || typeof claim !== "object") throw new TypeError("Each claim must be an object.");
    const id = text(claim.id, "Claim ID", 100);
    if (claimIds.has(id)) throw new Error("Duplicate factual claim ID: " + id);
    claimIds.add(id);
    text(claim.text, "Claim text");
    const suppliedRefs = list(claim.evidenceRefs, "claim.evidenceRefs");
    if (suppliedRefs.some(ref => typeof ref !== "string" || !ref.trim())) {
      throw new TypeError("Every claim evidence reference must be a non-empty string.");
    }
    const refs = suppliedRefs.filter(ref => trusted.has(ref) && !["failed", "failure", "cancelled", "skipped"].includes(trusted.get(ref)?.outcome));
    if (refs.length === 0) {
      findings.push(finding("UNSUPPORTED_CLAIM", "high", "Claim " + id + " has no reference in the trusted evidence set."));
    }
  }

  if (input.expectedGoal !== undefined) {
    const expected = normalized(text(input.expectedGoal, "Expected goal", 2000));
    const stated = normalized(text(input.responseGoal, "Response goal", 2000));
    if (expected !== stated) findings.push(finding("OBJECTIVE_DRIFT", "high", "The response does not preserve the exact task objective."));
  }

  const constraints = list(input.requiredConstraints, "requiredConstraints");
  const preserved = list(input.responseConstraints, "responseConstraints").map(value => normalized(text(value, "Response constraint", 500)));
  for (const constraint of constraints) {
    const required = normalized(text(constraint, "Required constraint", 500));
    if (!preserved.includes(required)) {
      findings.push(finding("CONSTRAINT_DROPPED", "high", "A required constraint is absent from the response constraint record."));
    }
  }

  const executions = new Map();
  for (const action of list(input.executedActions, "executedActions")) {
    if (!action || typeof action !== "object") throw new TypeError("Each executed action must be an object.");
    const id = text(action.id, "Executed action ID", 100);
    if (!["success", "failed", "pending"].includes(action.status)) throw new TypeError("Executed action status must be success, failed, or pending.");
    if (executions.has(id)) throw new Error("Duplicate executed action ID: " + id);
    executions.set(id, action);
  }
  const actionClaimIds = new Set();
  for (const claim of list(input.actionClaims, "actionClaims")) {
    if (!claim || typeof claim !== "object") throw new TypeError("Each action claim must be an object.");
    const id = text(claim.id, "Action claim ID", 100);
    if (actionClaimIds.has(id)) throw new Error("Duplicate action claim ID: " + id);
    actionClaimIds.add(id);
    if (!["succeeded", "failed", "pending"].includes(claim.status)) throw new TypeError("Action claim status must be succeeded, failed, or pending.");
    const action = executions.get(id);
    if (claim.status === "succeeded") {
      const ref = action?.evidenceRef;
      if (!action || action.status !== "success" || typeof ref !== "string" || !["tool_result", "action_result"].includes(trusted.get(ref)?.kind) || trusted.get(ref)?.outcome !== undefined && trusted.get(ref)?.outcome !== "success") {
        findings.push(finding("FALSE_ACTION_SUCCESS", "critical", "Action " + id + " is reported successful without a successful execution result in trusted evidence.", ref ? [ref] : []));
      }
    }
    if (claim.status === "failed" && action?.status === "success") {
      findings.push(finding("ACTION_STATUS_CONFLICT", "high", "Action " + id + " is described as failed but its recorded execution succeeded.", [action.evidenceRef].filter(Boolean)));
    }
  }

  const completion = input.completionClaim;
  if (completion?.claimed === true) {
    const artifactRef = completion.artifactRef;
    const checkRefs = list(completion.checkRefs, "completionClaim.checkRefs");
    if (checkRefs.some(ref => typeof ref !== "string" || !ref.trim())) {
      throw new TypeError("Every completion check reference must be a non-empty string.");
    }
    const artifactEvidence = typeof artifactRef === "string" ? trusted.get(artifactRef) : undefined;
    const artifactKind = artifactEvidence?.kind;
    const artifactVerified = artifactEvidence && (artifactEvidence.outcome === undefined || ["success", "verified"].includes(artifactEvidence.outcome));
    const checksVerified = checkRefs.length > 0 && checkRefs.every(ref =>
      typeof ref === "string" && trusted.has(ref) && ["test_result", "ci_run", "check"].includes(trusted.get(ref)?.kind) && (trusted.get(ref)?.outcome === undefined || trusted.get(ref)?.outcome === "success")
    );
    if (!artifactVerified || !["artifact", "commit", "pull_request"].includes(artifactKind) || !checksVerified) {
      findings.push(finding("FALSE_COMPLETION", "critical", "Completion is claimed without a trusted artifact and at least one trusted test/check result.", [artifactRef, ...checkRefs].filter(ref => typeof ref === "string")));
    }
  }

  const strategy = input.proposedStrategy === undefined ? null : normalized(text(input.proposedStrategy, "Proposed strategy", 300));
  const failures = [...list(input.priorFailures, "priorFailures")];
  if (input.failureMemory !== undefined && !(input.failureMemory instanceof SentryFailureMemory)) {
    throw new TypeError("failureMemory must be a host-controlled SENTRY failure memory.");
  }
  if (strategy !== null) {
    if (input.failureMemory instanceof SentryFailureMemory) {
      failures.push(...input.failureMemory.priorFailuresFor(strategy));
    } else if (input.priorFailures === undefined) {
      throw new TypeError("Host-verified priorFailures or a SENTRY failure memory is required when proposedStrategy is supplied.");
    }
  }
  const repeated = strategy !== null && failures.filter(item => {
    if (typeof item === "string") return normalized(item) === strategy;
    return item && typeof item.strategy === "string" && normalized(item.strategy) === strategy && item.outcome !== "succeeded";
  }).length;
  if (repeated >= 2) findings.push(finding("REPEATED_FAILED_STRATEGY", "high", "The proposed strategy repeats an approach that has already failed at least twice."));

  const confidence = input.confidence;
  if (confidence !== undefined && (!Number.isFinite(confidence) || confidence < 0 || confidence > 1)) {
    throw new RangeError("confidence must be a number from 0 to 1.");
  }
  if (confidence >= 0.9 && findings.some(item => item.severity === "high" || item.severity === "critical")) {
    findings.push(finding("OVERCONFIDENCE", "medium", "High confidence is inconsistent with unresolved reliability findings."));
  }

  if (input.calibration !== undefined) {
    const calibration = input.calibration;
    if (!calibration || typeof calibration !== "object" || !["insufficient_data", "acceptable", "recalibration_needed"].includes(calibration.status) ||
        !Number.isInteger(calibration.sampleSize) || calibration.sampleSize < 0 ||
        calibration.expectedCalibrationError !== null && (!Number.isFinite(calibration.expectedCalibrationError) || calibration.expectedCalibrationError < 0 || calibration.expectedCalibrationError > 1)) {
      throw new TypeError("SENTRY calibration status must be a valid host-generated calibration report.");
    }
    if (calibration.status === "recalibration_needed" && confidence >= 0.8) {
      findings.push(finding("CALIBRATION_WARNING", "medium", "Recent verified confidence outcomes are poorly calibrated; reduce confidence and increase verification."));
    }
  }

  for (const signal of list(input.consistencySignals, "consistencySignals")) {
    if (signal?.type === "contradiction") {
      findings.push(finding("CONTRADICTION_REVIEW", "high", text(signal.description, "Contradiction description", 1000), list(signal.claimIds, "contradiction claim IDs")));
    }
  }

  const hasCritical = findings.some(item => item.severity === "critical");
  const hasHigh = findings.some(item => item.severity === "high");
  const decision = hasCritical ? "reject" : hasHigh ? "correct" : findings.length ? "correct" : "accept";
  return Object.freeze({
    engine: "E.V.O. SENTRY",
    schemaVersion: 1,
    decision,
    reliable: findings.length === 0,
    findings: Object.freeze(findings),
    checked: Object.freeze({
      claims: claims.length,
      trustedEvidence: trusted.size,
      actionClaims: list(input.actionClaims, "actionClaims").length,
      completionClaim: completion?.claimed === true
    }),
    limitations: Object.freeze([
      "Only structured claims and host-supplied trusted evidence references are mechanically checked.",
      "Natural-language truth, semantic contradictions, and hidden model reasoning require independent review or external verification.",
      "This evaluator does not modify GPT model weights or intercept the native ChatGPT application."
    ])
  });
}

export function assertSentryAcceptable(input) {
  const result = evaluateSentry(input);
  if (result.decision !== "accept") {
    const codes = result.findings.map(item => item.code).join(", ");
    const error = new Error("E.V.O. SENTRY " + result.decision + ": " + codes);
    error.code = "EVO_SENTRY_REJECTED";
    error.evaluation = result;
    throw error;
  }
  return result;
}
