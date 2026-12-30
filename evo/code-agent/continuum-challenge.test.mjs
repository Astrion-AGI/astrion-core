import test from "node:test";
import assert from "node:assert/strict";
import { evaluateNextContinuumChallenge } from "./continuum-challenge.mjs";

const baseline = {
  recordId: "baseline-28m",
  durationMs: 28 * 60 * 1000,
  verificationStatus: "verified",
  safe: true,
  evidencePackageHash: "a".repeat(64)
};
const affordable = {
  verified: true, status: "affordable",
  estimatedCost: 0, availableBudget: 0,
  paidSpendAuthorized: false
};
const capable = {
  continuousRuntimeVerified: true,
  maxContinuousRuntimeMs: 60 * 60 * 1000,
  checkpointRecoveryVerified: true,
  independentMonitoringVerified: true
};

test("does not start a challenge or invent the 28-minute baseline", () => {
  const result = evaluateNextContinuumChallenge({ records: [] });
  assert.equal(result.eligible, false);
  assert.equal(result.reason, "verified_baseline_missing");
  assert.equal(result.nextTarget, "baseline_28m");
  assert.equal(result.automaticChallengeStarted, false);
});

test("requires a verified and safe baseline evidence package", () => {
  const result = evaluateNextContinuumChallenge({
    records: [{ ...baseline, verificationStatus: "reported" }],
    affordability: affordable,
    executionCapability: capable
  });
  assert.equal(result.reason, "verified_baseline_missing");
});

test("blocks when affordability or available budget is unknown", () => {
  const result = evaluateNextContinuumChallenge({
    records: [baseline], executionCapability: capable
  });
  assert.equal(result.reason, "affordability_not_proven");
});

test("blocks when current runtime cannot sustain one continuous hour", () => {
  const result = evaluateNextContinuumChallenge({
    records: [baseline], affordability: affordable,
    executionCapability: { ...capable, maxContinuousRuntimeMs: 4 * 60 * 1000 }
  });
  assert.equal(result.reason, "continuous_execution_capability_unverified");
});

test("permits only a proposal for the next target when every gate is evidenced", () => {
  const result = evaluateNextContinuumChallenge({
    records: [baseline], affordability: affordable,
    executionCapability: capable
  });
  assert.equal(result.eligible, true);
  assert.equal(result.nextTarget, "1h");
  assert.equal(result.durationMs, 60 * 60 * 1000);
  assert.equal(result.automaticChallengeStarted, false);
  assert.equal(result.paidSpendAuthorized, false);
  assert.equal(result.requiresSeparateOwnerApproval, true);
});

test("advances only one target beyond the latest verified record", () => {
  const result = evaluateNextContinuumChallenge({
    records: [baseline, {
      ...baseline, recordId: "one-hour", durationMs: 60 * 60 * 1000,
      evidencePackageHash: "b".repeat(64)
    }],
    affordability: affordable,
    executionCapability: { ...capable, maxContinuousRuntimeMs: 3 * 60 * 60 * 1000 }
  });
  assert.equal(result.nextTarget, "3h");
});
