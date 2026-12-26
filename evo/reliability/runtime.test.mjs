import test from "node:test";
import assert from "node:assert/strict";
import { SentryRuntime } from "./runtime.mjs";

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
