import { SentryEvidenceRegistry } from "./evidence-registry.mjs";
import { SentryFailureMemory } from "./failure-memory.mjs";
import { reviewModelResponse } from "./response-gate.mjs";
import { reviewWithIndependentCritic as runIndependentCritic } from "./independent-critic.mjs";
import { evaluateSentry } from "./sentry.mjs";
import { evaluateConfidenceCalibration } from "./calibration.mjs";
import { SentryCalibrationLedger } from "./calibration-ledger.mjs";

const MAX_SNAPSHOT_BYTES = 2_000_000;

/**
 * Host-owned SENTRY runtime. Keep this object and all mutation methods inside
 * the trusted application boundary. Persist snapshot() in protected storage;
 * restore only after the host has authenticated that stored snapshot.
 */
export class SentryRuntime {
  constructor({ evidenceRegistry = new SentryEvidenceRegistry(), failureMemory = new SentryFailureMemory(), calibrationLedger = new SentryCalibrationLedger() } = {}) {
    if (!(evidenceRegistry instanceof SentryEvidenceRegistry)) throw new TypeError("A SENTRY evidence registry is required.");
    if (!(failureMemory instanceof SentryFailureMemory)) throw new TypeError("A SENTRY failure memory is required.");
    if (!(calibrationLedger instanceof SentryCalibrationLedger)) throw new TypeError("A SENTRY calibration ledger is required.");
    this.evidenceRegistry = evidenceRegistry;
    this.failureMemory = failureMemory;
    this.calibrationLedger = calibrationLedger;
  }

  static restore({ snapshot, verifiedByHost } = {}) {
    if (verifiedByHost !== true) throw new Error("Restoring SENTRY runtime requires host-side authorization.");
    if (!snapshot || ![1, 2].includes(snapshot.schemaVersion) || !Array.isArray(snapshot.evidence) || !Array.isArray(snapshot.failures)) {
      throw new TypeError("SENTRY runtime snapshot is malformed or unsupported.");
    }
    const bytes = new TextEncoder().encode(JSON.stringify(snapshot)).byteLength;
    if (bytes > MAX_SNAPSHOT_BYTES) throw new RangeError("SENTRY runtime snapshot exceeds the size limit.");
    const evidenceRegistry = SentryEvidenceRegistry.restore({ records: snapshot.evidence, verifiedByHost: true });
    const failureMemory = SentryFailureMemory.restore({
      events: snapshot.failures,
      trustedEvidence: evidenceRegistry.auditSnapshot(),
      verifiedByHost: true
    });
    if (snapshot.schemaVersion >= 2 && !Array.isArray(snapshot.calibration)) throw new TypeError("SENTRY calibration snapshot is missing.");
    const calibrationLedger = SentryCalibrationLedger.restore({
      events: Array.isArray(snapshot.calibration) ? snapshot.calibration : [],
      trustedEvidence: evidenceRegistry.auditSnapshot(),
      verifiedByHost: true
    });
    return new SentryRuntime({ evidenceRegistry, failureMemory, calibrationLedger });
  }

  recordToolResult(result) { return this.evidenceRegistry.recordToolResult(result); }
  recordCiRun(result) { return this.evidenceRegistry.recordCiRun(result); }
  recordTestResult(result) { return this.evidenceRegistry.recordTestResult(result); }
  recordCheckResult(result) { return this.evidenceRegistry.recordCheckResult(result); }
  recordArtifact(result) { return this.evidenceRegistry.recordArtifact(result); }

  recordVerifiedFailure({ strategy, failureCode, summary, evidenceRefs } = {}) {
    return this.failureMemory.recordVerifiedFailure({
      strategy, failureCode, summary, evidenceRefs,
      trustedEvidence: this.evidenceRegistry.auditSnapshot(),
      verifiedByHost: true
    });
  }

  recordVerifiedCorrection({ strategy, failureCode, correction, evidenceRefs } = {}) {
    return this.failureMemory.recordVerifiedCorrection({
      strategy, failureCode, correction, evidenceRefs,
      trustedEvidence: this.evidenceRegistry.snapshot(),
      verifiedByHost: true
    });
  }

  recordConfidencePrediction(input) {
    return this.calibrationLedger.recordPrediction(input);
  }

  resolveConfidencePrediction(input) {
    return this.calibrationLedger.resolvePrediction({
      ...input,
      trustedEvidence: this.evidenceRegistry.auditSnapshot(),
      verifiedByHost: true
    });
  }

  calibrationReport(options = {}) {
    return this.calibrationLedger.evaluate({
      ...options,
      trustedEvidence: this.evidenceRegistry.auditSnapshot()
    });
  }

  evaluateCalibration(predictions, options = {}) {
    return evaluateConfidenceCalibration({
      ...options,
      predictions,
      trustedEvidence: this.evidenceRegistry.snapshot()
    });
  }

  async reviewWithIndependentCritic(input = {}) {
    if (input.proposedStrategy !== undefined) {
      const strategyReview = evaluateSentry({ failureMemory: this.failureMemory, proposedStrategy: input.proposedStrategy });
      if (strategyReview.decision !== "accept") throw new Error("E.V.O. SENTRY blocked independent review strategy: " + strategyReview.findings.map(item => item.code).join(", "));
    }
    return runIndependentCritic({
      ...input,
      evidenceRegistry: this.evidenceRegistry,
      failureMemory: this.failureMemory,
      calibration: this.calibrationReport()
    });
  }

  review(input = {}) {
    return reviewModelResponse({
      ...input,
      failureMemory: this.failureMemory,
      calibration: this.calibrationReport(),
      evidenceRegistry: this.evidenceRegistry
    });
  }

  snapshot() {
    const snapshot = {
      schemaVersion: 2,
      evidence: this.evidenceRegistry.auditSnapshot(),
      failures: this.failureMemory.snapshot(),
      calibration: this.calibrationLedger.snapshot()
    };
    if (new TextEncoder().encode(JSON.stringify(snapshot)).byteLength > MAX_SNAPSHOT_BYTES) {
      throw new RangeError("SENTRY runtime snapshot exceeds the size limit.");
    }
    return Object.freeze(snapshot);
  }
}
