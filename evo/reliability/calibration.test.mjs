import test from "node:test";
import assert from "node:assert/strict";
import { evaluateConfidenceCalibration } from "./calibration.mjs";

const evidence = [
  { ref: "ci:success", kind: "ci_run", outcome: "success" },
  { ref: "ci:failure", kind: "ci_run", outcome: "failure" },
  { ref: "tool:success", kind: "tool_result", outcome: "success" },
  { ref: "tool:failure", kind: "tool_result", outcome: "failed" }
];

test("computes Brier score and calibration error from trusted outcomes", () => {
  const result = evaluateConfidenceCalibration({
    predictions: [
      { id: "p1", confidence: 0.9, evidenceRef: "ci:success" },
      { id: "p2", confidence: 0.9, evidenceRef: "ci:failure" },
      { id: "p3", confidence: 0.1, evidenceRef: "tool:failure" },
      { id: "p4", confidence: 0.1, evidenceRef: "tool:success" }
    ],
    trustedEvidence: evidence,
    minSampleSize: 4,
    bins: 5
  });
  assert.equal(result.sampleSize, 4);
  assert.equal(result.status, "recalibration_needed");
  assert.ok(result.brierScore > 0.3);
  assert.ok(result.expectedCalibrationError > 0.3);
});

test("reports insufficient data instead of claiming calibration from tiny samples", () => {
  const result = evaluateConfidenceCalibration({
    predictions: [{ id: "p1", confidence: 0.8, evidenceRef: "ci:success" }],
    trustedEvidence: evidence,
    minSampleSize: 20
  });
  assert.equal(result.status, "insufficient_data");
});

test("rejects untrusted or non-final evidence outcomes", () => {
  assert.throws(() => evaluateConfidenceCalibration({
    predictions: [{ id: "p1", confidence: 0.8, evidenceRef: "invented" }],
    trustedEvidence: evidence
  }), /no trusted outcome evidence/);
  assert.throws(() => evaluateConfidenceCalibration({
    predictions: [{ id: "p1", confidence: 0.8, evidenceRef: "pending" }],
    trustedEvidence: [{ ref: "pending", kind: "tool_result", outcome: "observed" }]
  }), /without a final success\/failure outcome/);
});

test("rejects malformed confidence and duplicate evidence refs", () => {
  assert.throws(() => evaluateConfidenceCalibration({
    predictions: [{ id: "p1", confidence: 1.1, evidenceRef: "ci:success" }],
    trustedEvidence: evidence
  }), /confidence must be between/);
  assert.throws(() => evaluateConfidenceCalibration({
    predictions: [],
    trustedEvidence: [
      { ref: "same", kind: "ci_run", outcome: "success" },
      { ref: "same", kind: "ci_run", outcome: "failure" }
    ]
  }), /Duplicate trusted evidence/);
});

test("does not inflate calibration samples by reusing the same outcome", () => {
  assert.throws(() => evaluateConfidenceCalibration({
    predictions: [
      { id: "p1", confidence: 0.8, evidenceRef: "ci:success" },
      { id: "p2", confidence: 0.7, evidenceRef: "ci:success" }
    ],
    trustedEvidence: evidence
  }), /distinct outcome evidence reference/);
});
