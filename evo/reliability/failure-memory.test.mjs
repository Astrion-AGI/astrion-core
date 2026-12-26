import test from "node:test";
import assert from "node:assert/strict";
import { SentryFailureMemory } from "./failure-memory.mjs";

const failedEvidence = [
  { ref: "ci:run-1", kind: "ci_run", outcome: "failure" },
  { ref: "test:run-2", kind: "test_result", outcome: "failed" }
];
const repeatFailureEvidence = [
  { ref: "ci:run-4", kind: "ci_run", outcome: "failure" }
];
const successfulEvidence = [
  { ref: "ci:run-3", kind: "ci_run", outcome: "success" }
];

test("stores only host-verified failures backed by trusted failed execution evidence", () => {
  const memory = new SentryFailureMemory();
  assert.throws(() => memory.recordVerifiedFailure({
    strategy: "retry same provider", failureCode: "TIMEOUT", summary: "Timed out",
    evidenceRefs: ["ci:run-1"], trustedEvidence: failedEvidence
  }), /host-side verification/);
  assert.throws(() => memory.recordVerifiedFailure({
    strategy: "retry same provider", failureCode: "TIMEOUT", summary: "Timed out",
    evidenceRefs: ["ci:run-1"], trustedEvidence: successfulEvidence, verifiedByHost: true
  }), /trusted, observed failed/);
  const entry = memory.recordVerifiedFailure({
    strategy: "Retry same provider", failureCode: "TIMEOUT", summary: "Provider timed out twice",
    evidenceRefs: ["ci:run-1", "test:run-2"], trustedEvidence: failedEvidence, verifiedByHost: true
  });
  assert.match(entry.id, /^[a-f0-9]{64}$/);
  assert.equal(memory.size, 1);
});

test("fingerprints normalized strategy and failure code while counting repeated attempts", () => {
  const memory = new SentryFailureMemory();
  const input = {
    strategy: "Retry same provider", failureCode: "TIMEOUT", summary: "Timed out",
    evidenceRefs: ["ci:run-1"], trustedEvidence: failedEvidence, verifiedByHost: true
  };
  memory.recordVerifiedFailure(input);
  const repeated = memory.recordVerifiedFailure({
    ...input, strategy: "  retry   SAME provider ", failureCode: "timeout", evidenceRefs: ["ci:run-4"], trustedEvidence: repeatFailureEvidence
  });
  assert.equal(memory.size, 1);
  assert.equal(repeated.occurrenceCount, 2);
  assert.equal(memory.priorFailuresFor("Retry same provider").length, 2);
});

test("corrections require separate trusted success evidence and remain immutable", () => {
  const memory = new SentryFailureMemory();
  memory.recordVerifiedFailure({
    strategy: "Retry same provider", failureCode: "TIMEOUT", summary: "Timed out",
    evidenceRefs: ["ci:run-1"], trustedEvidence: failedEvidence, verifiedByHost: true
  });
  assert.throws(() => memory.recordVerifiedCorrection({
    strategy: "Retry same provider", failureCode: "TIMEOUT", correction: "Use bounded backoff",
    evidenceRefs: ["ci:run-1"], trustedEvidence: failedEvidence, verifiedByHost: true
  }), /trusted, observed successful/);
  const corrected = memory.recordVerifiedCorrection({
    strategy: "Retry same provider", failureCode: "TIMEOUT", correction: "Use bounded backoff",
    evidenceRefs: ["ci:run-3"], trustedEvidence: successfulEvidence, verifiedByHost: true
  });
  assert.equal(corrected.correction, "Use bounded backoff");
  assert.throws(() => memory.recordVerifiedCorrection({
    strategy: "Retry same provider", failureCode: "TIMEOUT", correction: "Try again",
    evidenceRefs: ["ci:run-3"], trustedEvidence: successfulEvidence, verifiedByHost: true
  }), /immutable/);
});

test("findRepeatedStrategy returns evidence-backed lessons without exposing mutation", () => {
  const memory = new SentryFailureMemory();
  memory.recordVerifiedFailure({
    strategy: "Retry same provider", failureCode: "TIMEOUT", summary: "Timed out",
    evidenceRefs: ["ci:run-1"], trustedEvidence: failedEvidence, verifiedByHost: true
  });
  assert.equal(memory.findRepeatedStrategy(" retry  same provider ").length, 1);
  assert.equal(memory.findRepeatedStrategy("different approach").length, 0);
  assert.equal(Object.isFrozen(memory.snapshot()[0].evidenceRefs), true);
});

test("failure and correction are retained as separate immutable audit events", () => {
  const memory = new SentryFailureMemory();
  memory.recordVerifiedFailure({
    strategy: "Retry same provider", failureCode: "TIMEOUT", summary: "Timed out",
    evidenceRefs: ["ci:run-1"], trustedEvidence: failedEvidence, verifiedByHost: true
  });
  memory.recordVerifiedCorrection({
    strategy: "Retry same provider", failureCode: "TIMEOUT", correction: "Use bounded backoff",
    evidenceRefs: ["ci:run-3"], trustedEvidence: successfulEvidence, verifiedByHost: true
  });
  assert.deepEqual(memory.snapshot().map(event => event.type), ["verified_failure", "verified_correction"]);
  assert.equal(memory.size, 1);
});

test("restores append-only history only with host authorization and trusted evidence", () => {
  const memory = new SentryFailureMemory();
  memory.recordVerifiedFailure({
    strategy: "Retry same provider", failureCode: "TIMEOUT", summary: "Timed out",
    evidenceRefs: ["ci:run-1"], trustedEvidence: failedEvidence, verifiedByHost: true
  });
  memory.recordVerifiedCorrection({
    strategy: "Retry same provider", failureCode: "TIMEOUT", correction: "Use bounded backoff",
    evidenceRefs: ["ci:run-3"], trustedEvidence: successfulEvidence, verifiedByHost: true
  });
  const events = memory.snapshot();
  assert.throws(() => SentryFailureMemory.restore({ events, trustedEvidence: [...failedEvidence, ...successfulEvidence] }), /host-side authorization/);
  const restored = SentryFailureMemory.restore({
    events, trustedEvidence: [...failedEvidence, ...successfulEvidence], verifiedByHost: true
  });
  assert.deepEqual(restored.snapshot().map(event => event.type), ["verified_failure", "verified_correction"]);
  assert.equal(restored.findRepeatedStrategy("Retry same provider")[0].correction, "Use bounded backoff");
});

test("restored failure history feeds repeated-strategy detection", () => {
  const memory = new SentryFailureMemory();
  memory.recordVerifiedFailure({
    strategy: "Retry same provider", failureCode: "TIMEOUT", summary: "Timed out",
    evidenceRefs: ["ci:run-1"], trustedEvidence: failedEvidence, verifiedByHost: true
  });
  const prior = memory.priorFailuresFor("retry same provider");
  assert.equal(prior.length, 1);
  assert.equal(prior[0].outcome, "failed");
});

test("rejects duplicate trusted evidence references", () => {
  const memory = new SentryFailureMemory();
  assert.throws(() => memory.recordVerifiedFailure({
    strategy: "Retry same provider", failureCode: "TIMEOUT", summary: "Timed out",
    evidenceRefs: ["ci:run-1"], trustedEvidence: [...failedEvidence, failedEvidence[0]], verifiedByHost: true
  }), /Duplicate trusted evidence reference/);
});
test("rejects tampered restored failure fingerprints and duplicate correction evidence", () => {
  const memory = new SentryFailureMemory();
  memory.recordVerifiedFailure({
    strategy: "Retry same provider", failureCode: "TIMEOUT", summary: "Timed out",
    evidenceRefs: ["ci:run-1"], trustedEvidence: failedEvidence, verifiedByHost: true
  });
  const tampered = memory.snapshot().map(event => ({ ...event, id: "0".repeat(64) }));
  assert.throws(() => SentryFailureMemory.restore({
    events: tampered, trustedEvidence: failedEvidence, verifiedByHost: true
  }), /fingerprint is invalid/);
  assert.throws(() => memory.recordVerifiedCorrection({
    strategy: "Retry same provider", failureCode: "TIMEOUT", correction: "Use bounded backoff",
    evidenceRefs: ["ci:run-3"], trustedEvidence: [...successfulEvidence, successfulEvidence[0]], verifiedByHost: true
  }), /Duplicate trusted evidence reference/);
});
test("restores repeated identical failure occurrences from the append-only event log", () => {
  const memory = new SentryFailureMemory();
  memory.recordVerifiedFailure({
    strategy: "Retry same provider", failureCode: "TIMEOUT", summary: "First timeout",
    evidenceRefs: ["ci:run-1"], trustedEvidence: failedEvidence, verifiedByHost: true
  });
  memory.recordVerifiedFailure({
    strategy: "retry same provider", failureCode: "TIMEOUT", summary: "Second timeout",
    evidenceRefs: ["ci:run-4"], trustedEvidence: repeatFailureEvidence, verifiedByHost: true
  });
  const restored = SentryFailureMemory.restore({
    events: memory.snapshot(), trustedEvidence: [...failedEvidence, ...repeatFailureEvidence], verifiedByHost: true
  });
  assert.equal(restored.size, 1);
  assert.equal(restored.priorFailuresFor("retry same provider").length, 2);
});
test("a verified correction resolves only the failures it covers", () => {
  const memory = new SentryFailureMemory();
  memory.recordVerifiedFailure({
    strategy: "Retry same provider", failureCode: "TIMEOUT", summary: "First timeout",
    evidenceRefs: ["ci:run-1"], trustedEvidence: failedEvidence, verifiedByHost: true
  });
  memory.recordVerifiedFailure({
    strategy: "Retry same provider", failureCode: "TIMEOUT", summary: "Second timeout",
    evidenceRefs: ["ci:run-4"], trustedEvidence: repeatFailureEvidence, verifiedByHost: true
  });
  const firstCorrectionEvidence = [{ ref: "ci:run-5", kind: "ci_run", outcome: "success" }];
  memory.recordVerifiedCorrection({
    strategy: "Retry same provider", failureCode: "TIMEOUT", correction: "Use bounded backoff",
    evidenceRefs: ["ci:run-5"], trustedEvidence: firstCorrectionEvidence, verifiedByHost: true
  });
  assert.deepEqual(memory.priorFailuresFor("Retry same provider").map(item => item.outcome), ["corrected", "failed"]);
  const secondCorrectionEvidence = [{ ref: "ci:run-6", kind: "ci_run", outcome: "success" }];
  memory.recordVerifiedCorrection({
    strategy: "Retry same provider", failureCode: "TIMEOUT", correction: "Use bounded backoff with circuit breaker",
    evidenceRefs: ["ci:run-6"], trustedEvidence: secondCorrectionEvidence, verifiedByHost: true
  });
  assert.deepEqual(memory.priorFailuresFor("Retry same provider").map(item => item.outcome), ["corrected", "corrected"]);
});