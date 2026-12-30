const TARGETS = Object.freeze([
  { id: "1h", durationMs: 60 * 60 * 1000 },
  { id: "3h", durationMs: 3 * 60 * 60 * 1000 },
  { id: "6h", durationMs: 6 * 60 * 60 * 1000 },
  { id: "12h", durationMs: 12 * 60 * 60 * 1000 }
]);

function plainRecord(value) {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function blocked(reason, message, nextTarget = null) {
  return Object.freeze({
    eligible: false,
    reason,
    message,
    nextTarget,
    automaticChallengeStarted: false,
    paidSpendAuthorized: false
  });
}

/**
 * Evaluates the next CONTINUUM endurance level. This function never starts a
 * challenge. It requires a verified prior record, a measured affordability
 * assessment, and a runtime capable of one genuinely continuous session.
 */
export function evaluateNextContinuumChallenge({
  records = [],
  affordability = null,
  executionCapability = null
} = {}) {
  if (!Array.isArray(records)) return blocked("invalid_record_ledger", "The versioned CONTINUUM record ledger is invalid.");
  const verified = records
    .filter(record => plainRecord(record) && record.verificationStatus === "verified" &&
      record.safe === true && record.evidencePackageHash &&
      /^[a-f0-9]{64}$/i.test(record.evidencePackageHash))
    .sort((a, b) => Number(a.durationMs || 0) - Number(b.durationMs || 0));
  const previous = verified.at(-1);
  if (!previous) {
    return blocked("verified_baseline_missing",
      "No verified 28-minute baseline record is available. Preserve and verify the baseline before attempting a longer challenge.",
      "baseline_28m");
  }
  if (!Number.isSafeInteger(previous.durationMs) || previous.durationMs < 28 * 60 * 1000) {
    return blocked("baseline_below_required_duration",
      "The latest verified record does not establish the 28-minute baseline.");
  }
  const nextTarget = TARGETS.find(target => target.durationMs > previous.durationMs);
  if (!nextTarget) return blocked("maximum_initial_target_verified", "All initial CONTINUUM endurance levels have verified records.");

  if (!plainRecord(affordability) || affordability.verified !== true ||
      affordability.status !== "affordable" ||
      !Number.isFinite(affordability.estimatedCost) || affordability.estimatedCost < 0 ||
      !Number.isFinite(affordability.availableBudget) || affordability.availableBudget < affordability.estimatedCost ||
      affordability.paidSpendAuthorized !== false) {
    return blocked("affordability_not_proven",
      "The next challenge is blocked until its resource cost and available budget are measured and verified. No paid spend is authorised.",
      nextTarget.id);
  }
  if (!plainRecord(executionCapability) ||
      executionCapability.continuousRuntimeVerified !== true ||
      !Number.isSafeInteger(executionCapability.maxContinuousRuntimeMs) ||
      executionCapability.maxContinuousRuntimeMs < nextTarget.durationMs ||
      executionCapability.checkpointRecoveryVerified !== true ||
      executionCapability.independentMonitoringVerified !== true) {
    return blocked("continuous_execution_capability_unverified",
      "The current runtime has not demonstrated a single uninterrupted session, independent monitoring, and verified recovery for the next target. Separate scheduled invocations cannot be combined into one record.",
      nextTarget.id);
  }

  return Object.freeze({
    eligible: true,
    reason: "all_preceding_gates_verified",
    nextTarget: nextTarget.id,
    durationMs: nextTarget.durationMs,
    automaticChallengeStarted: false,
    paidSpendAuthorized: false,
    requiresSeparateOwnerApproval: true
  });
}

export const CONTINUUM_INITIAL_TARGETS = TARGETS;
