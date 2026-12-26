import test from "node:test";
import assert from "node:assert/strict";
import { SentryRuntime } from "./runtime.mjs";

const waitForNextMillisecond = () => new Promise(resolve => setTimeout(resolve, 3));

test("SENTRY runtime persists and restores trusted evidence and verified failure lessons", () => {
  const runtime = new SentryRuntime();
  runtime.recordTestResult({ ref: "test:runtime-1", testName: "provider attempt one", status: "failed" });
  runtime.recordVerifiedFailure({
    strategy: "retry same provider", failureCode: "TIMEOUT", summary: "Provider timed out.",
    evidenceRefs: ["test:runtime-1"]
  });
  runtime.recordCiRun({ ref: "ci:runtime-2", workflow: "provider attempt two", conclusion: "failure" });
  runtime.recordVerifiedFailure({
    strategy: "retry same provider", failureCode: "TIMEOUT", summary: "Provider timed out again.",
    evidenceRefs: ["ci:runtime-2"]
  });
  const review = {
    responseText: "I will retry the same provider.",
    claimInventoryComplete: true,
    claims: [],
    proposedStrategy: "retry same provider"
  };
  assert.ok(runtime.review(review).findings.some(item => item.code === "REPEATED_FAILED_STRATEGY"));
  const snapshot = runtime.snapshot();
  assert.throws(() => SentryRuntime.restore({ snapshot }), /host-side authorization/);
  const restored = SentryRuntime.restore({ snapshot, verifiedByHost: true });
  assert.equal(restored.evidenceRegistry.size, 2);
  assert.equal(restored.failureMemory.priorFailuresFor("retry same provider").length, 2);
  assert.ok(restored.review(review).findings.some(item => item.code === "REPEATED_FAILED_STRATEGY"));
});

test("runtime cannot register a correction without separate successful execution evidence", () => {
  const runtime = new SentryRuntime();
  runtime.recordTestResult({ ref: "test:runtime-fail", testName: "provider attempt", status: "failed" });
  runtime.recordVerifiedFailure({
    strategy: "retry same provider", failureCode: "TIMEOUT", summary: "Provider timed out.",
    evidenceRefs: ["test:runtime-fail"]
  });
  assert.throws(() => runtime.recordVerifiedCorrection({
    strategy: "retry same provider", failureCode: "TIMEOUT",
    correction: "Use bounded backoff", evidenceRefs: ["test:runtime-fail"]
  }), /trusted, observed successful/);
  runtime.recordTestResult({ ref: "test:runtime-success", testName: "bounded backoff validation", status: "success" });
  const correction = runtime.recordVerifiedCorrection({
    strategy: "retry same provider", failureCode: "TIMEOUT",
    correction: "Use bounded backoff", evidenceRefs: ["test:runtime-success"]
  });
  assert.equal(correction.correction, "Use bounded backoff");
});

test("runtime rejects oversized or malformed snapshots", () => {
  assert.throws(() => SentryRuntime.restore({ snapshot: {}, verifiedByHost: true }), /malformed/);
});

test("runtime calibration accepts only distinct trusted final outcomes", () => {
  const runtime = new SentryRuntime();
  runtime.recordTestResult({ ref: "calibration:success", testName: "verified outcome one", status: "success" });
  runtime.recordCiRun({ ref: "calibration:failure", workflow: "verified outcome two", conclusion: "failure" });
  const result = runtime.evaluateCalibration([
    { id: "prediction-1", confidence: 0.9, evidenceRef: "calibration:success" },
    { id: "prediction-2", confidence: 0.8, evidenceRef: "calibration:failure" }
  ]);
  assert.equal(result.sampleSize, 2);
  assert.equal(result.status, "insufficient_data");
  assert.throws(() => runtime.evaluateCalibration([
    { id: "prediction-1", confidence: 0.9, evidenceRef: "calibration:success" },
    { id: "prediction-2", confidence: 0.8, evidenceRef: "calibration:success" }
  ]), /distinct outcome evidence reference/);
});
test("runtime persists confidence predictions and resolves them against trusted final outcomes", async () => {
  const runtime = new SentryRuntime();
  runtime.recordConfidencePrediction({ id: "prediction-success", confidence: 0.9, modelId: "provider-a", taskRef: "task-1" });
  runtime.recordConfidencePrediction({ id: "prediction-failure", confidence: 0.8, modelId: "provider-a", taskRef: "task-2" });
  await waitForNextMillisecond();
  runtime.recordTestResult({ ref: "outcome:success", testName: "task one validation", status: "success" });
  runtime.recordCiRun({ ref: "outcome:failure", workflow: "task two validation", conclusion: "failure" });
  runtime.resolveConfidencePrediction({ id: "prediction-success", evidenceRef: "outcome:success" });
  runtime.resolveConfidencePrediction({ id: "prediction-failure", evidenceRef: "outcome:failure" });
  assert.equal(runtime.calibrationReport().sampleSize, 2);
  assert.throws(() => runtime.resolveConfidencePrediction({ id: "prediction-success", evidenceRef: "outcome:success" }), /only once/);
  const restored = SentryRuntime.restore({ snapshot: runtime.snapshot(), verifiedByHost: true });
  assert.equal(restored.calibrationLedger.resolvedCount, 2);
  assert.equal(restored.calibrationReport().sampleSize, 2);
});

test("calibration ledger requires a distinct trusted outcome for every prediction", async () => {
  const runtime = new SentryRuntime();
  runtime.recordConfidencePrediction({ id: "prediction-one", confidence: 0.7, modelId: "provider-a" });
  runtime.recordConfidencePrediction({ id: "prediction-two", confidence: 0.6, modelId: "provider-a" });
  await waitForNextMillisecond();
  runtime.recordTestResult({ ref: "outcome:one", testName: "first outcome", status: "success" });
  runtime.resolveConfidencePrediction({ id: "prediction-one", evidenceRef: "outcome:one" });
  assert.throws(() => runtime.resolveConfidencePrediction({ id: "prediction-two", evidenceRef: "outcome:one" }), /distinct final outcome reference/);
});
test("poor verified calibration automatically warns on high-confidence response review", async () => {
  const runtime = new SentryRuntime();
  for (let index = 0; index < 20; index++) {
    const id = "calibration-prediction-" + index;
    const ref = "calibration-outcome-" + index;
    runtime.recordConfidencePrediction({ id, confidence: 0.99, modelId: "provider-a" });
    await waitForNextMillisecond();
    runtime.recordTestResult({ ref, testName: "verified failed outcome " + index, status: "failed" });
    runtime.resolveConfidencePrediction({ id, evidenceRef: ref });
  }
  assert.equal(runtime.calibrationReport().status, "recalibration_needed");
  const result = runtime.review({
    responseText: "This result is certain.", claimInventoryComplete: true, claims: [], confidence: 0.95
  });
  assert.ok(result.findings.some(item => item.code === "CALIBRATION_WARNING"));
});
test("restores version-one SENTRY runtime snapshots without a calibration ledger", () => {
  const runtime = new SentryRuntime();
  runtime.recordTestResult({ ref: "legacy:check", testName: "legacy verified test", status: "success" });
  const current = runtime.snapshot();
  const legacy = { schemaVersion: 1, evidence: current.evidence, failures: [] };
  const restored = SentryRuntime.restore({ snapshot: legacy, verifiedByHost: true });
  assert.equal(restored.evidenceRegistry.size, 1);
  assert.equal(restored.calibrationLedger.size, 0);
});
test("runtime applies host evidence and calibration to independent critic review", async () => {
  const runtime = new SentryRuntime();
  runtime.recordToolResult({ ref: "critic:source", toolName: "host source retrieval", status: "success" });
  const result = await runtime.reviewWithIndependentCritic({
    responseText: "The verified source supports this statement.",
    primaryModelId: "primary-model", criticModelId: "independent-critic",
    extractClaims: async () => ({ complete: true, claims: [{ id: "c1", text: "The verified source supports this statement.", evidenceRefs: ["critic:source"] }] }),
    critic: async () => ({ unsupportedClaimIds: [], contradictions: [], objectiveDrift: false })
  });
  assert.equal(result.decision, "accept");
  assert.equal(result.independentReview.declaredDistinctFromPrimary, true);
  assert.equal(result.independentReview.independenceVerified, false);
});

test("runtime blocks repeated strategy before invoking the independent critic", async () => {
  const runtime = new SentryRuntime();
  runtime.recordTestResult({ ref: "critic:failure-1", testName: "first failed attempt", status: "failed" });
  runtime.recordTestResult({ ref: "critic:failure-2", testName: "second failed attempt", status: "failed" });
  runtime.recordVerifiedFailure({
    strategy: "retry same provider", failureCode: "TIMEOUT", summary: "First timeout", evidenceRefs: ["critic:failure-1"]
  });
  runtime.recordVerifiedFailure({
    strategy: "retry same provider", failureCode: "TIMEOUT", summary: "Second timeout", evidenceRefs: ["critic:failure-2"]
  });
  let criticCalls = 0;
  await assert.rejects(runtime.reviewWithIndependentCritic({
    responseText: "Retry the same provider.", primaryModelId: "primary", criticModelId: "critic",
    proposedStrategy: "retry same provider",
    extractClaims: async () => ({ complete: true, claims: [] }),
    critic: async () => { criticCalls++; return {}; }
  }), /REPEATED_FAILED_STRATEGY/);
  assert.equal(criticCalls, 0);
});

test("runtime refuses to emit snapshots beyond the durable storage size limit", () => {
  const runtime = new SentryRuntime();
  const modelId = "m".repeat(200);
  const taskRef = "t".repeat(200);
  for (let index = 0; index < 6000; index++) {
    runtime.recordConfidencePrediction({
      id: "prediction-" + index,
      confidence: 0.5,
      modelId,
      taskRef
    });
  }
  assert.throws(() => runtime.snapshot(), /exceeds the size limit/);
});

test("calibration refuses to resolve a prediction against evidence recorded beforehand", async () => {
  const runtime = new SentryRuntime();
  runtime.recordTestResult({
    ref: "outcome:preexisting", testName: "prior validation", status: "success"
  });
  await new Promise(resolve => setTimeout(resolve, 5));
  runtime.recordConfidencePrediction({ id: "prediction-after", confidence: 0.9, modelId: "provider-a" });
  assert.throws(() => runtime.resolveConfidencePrediction({
    id: "prediction-after", evidenceRef: "outcome:preexisting"
  }), /recorded after its confidence prediction/);
});

test("calibration preserves original evidence timestamps across snapshot restore", async () => {
  const runtime = new SentryRuntime();
  runtime.recordConfidencePrediction({ id: "prediction-before", confidence: 0.9, modelId: "provider-a" });
  await waitForNextMillisecond();
  runtime.recordTestResult({ ref: "outcome:after", testName: "subsequent validation", status: "success" });
  runtime.resolveConfidencePrediction({ id: "prediction-before", evidenceRef: "outcome:after" });
  const restored = SentryRuntime.restore({ snapshot: runtime.snapshot(), verifiedByHost: true });
  assert.equal(restored.calibrationReport().sampleSize, 1);
});


test("confidence prediction timestamps are host-assigned, not model-supplied", () => {
  const runtime = new SentryRuntime();
  runtime.recordConfidencePrediction({
    id: "host-timed-prediction", confidence: 0.8, modelId: "provider-a",
    recordedAt: "2000-01-01T00:00:00.000Z"
  });
  const event = runtime.snapshot().calibration[0];
  assert.notEqual(event.recordedAt, "2000-01-01T00:00:00.000Z");
  assert.ok(Number.isFinite(Date.parse(event.recordedAt)));
});
