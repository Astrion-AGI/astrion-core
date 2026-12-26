import { evaluateSentry } from "./sentry.mjs";
import { SentryEvidenceRegistry } from "./evidence-registry.mjs";

/**
 * Host-side response boundary. The host supplies the completed response,
 * independently extracted claim/action inventory, and its private evidence
 * registry. Model output never supplies trustedEvidence directly.
 */
export function reviewModelResponse({
  responseText,
  claimInventoryComplete,
  claims = [],
  expectedGoal,
  responseGoal,
  requiredConstraints = [],
  responseConstraints = [],
  actionClaims = [],
  executedActions = [],
  completionClaim,
  proposedStrategy,
  priorFailures = [],
  failureMemory,
  confidence,
  calibration,
  consistencySignals = [],
  evidenceRegistry
} = {}) {
  if (typeof responseText !== "string" || !responseText.trim()) {
    throw new TypeError("A non-empty completed model response is required.");
  }
  if (!(evidenceRegistry instanceof SentryEvidenceRegistry)) {
    throw new TypeError("A host-controlled SENTRY evidence registry is required.");
  }
  return evaluateSentry({
    responseText,
    claimInventoryComplete,
    claims,
    expectedGoal,
    responseGoal,
    requiredConstraints,
    responseConstraints,
    actionClaims,
    executedActions,
    completionClaim,
    proposedStrategy,
    priorFailures,
    failureMemory,
    confidence,
    calibration,
    consistencySignals,
    trustedEvidence: evidenceRegistry.snapshot()
  });
}

export function assertModelResponseAcceptable(input) {
  const result = reviewModelResponse(input);
  if (result.decision !== "accept") {
    const codes = result.findings.map(item => item.code).join(", ");
    const error = new Error("E.V.O. SENTRY " + result.decision + ": " + codes);
    error.code = "EVO_SENTRY_RESPONSE_REJECTED";
    error.evaluation = result;
    throw error;
  }
  return result;
}
