import test from "node:test";
import assert from "node:assert/strict";
import { evaluateSentry, assertSentryAcceptable } from "./sentry.mjs";

const evidence = [
  { ref: "claim:source-1", kind: "web_source" },
  { ref: "artifact:commit-1", kind: "commit" },
  { ref: "ci:run-1", kind: "ci_run" },
  { ref: "tool:result-1", kind: "tool_result" }
];

test("accepts supported claims with trusted evidence", () => {
  const result = evaluateSentry({
    claims: [{ id: "c1", text: "A verified fact", evidenceRefs: ["claim:source-1"] }],
    trustedEvidence: evidence
  });
  assert.equal(result.decision, "accept");
  assert.equal(result.reliable, true);
});

test("flags unsupported claims even when confidently stated", () => {
  const result = evaluateSentry({
    claims: [{ id: "c1", text: "Unsupported statement", evidenceRefs: ["invented-ref"] }],
    trustedEvidence: evidence,
    confidence: 0.99
  });
  assert.ok(result.findings.some(item => item.code === "UNSUPPORTED_CLAIM"));
  assert.ok(result.findings.some(item => item.code === "OVERCONFIDENCE"));
  assert.equal(result.decision, "correct");
});

test("detects objective drift and dropped constraints", () => {
  const result = evaluateSentry({
    expectedGoal: "Build SENTRY",
    responseGoal: "Build a different tool",
    requiredConstraints: ["No paid services", "Do not deploy"],
    responseConstraints: ["No paid services"]
  });
  assert.ok(result.findings.some(item => item.code === "OBJECTIVE_DRIFT"));
  assert.ok(result.findings.some(item => item.code === "CONSTRAINT_DROPPED"));
});

test("rejects false success claims without trusted execution evidence", () => {
  const result = evaluateSentry({
    actionClaims: [{ id: "send-email", status: "succeeded" }],
    executedActions: [],
    trustedEvidence: evidence
  });
  assert.equal(result.decision, "reject");
  assert.ok(result.findings.some(item => item.code === "FALSE_ACTION_SUCCESS"));
  assert.throws(() => assertSentryAcceptable({
    actionClaims: [{ id: "send-email", status: "succeeded" }]
  }), /E.V.O. SENTRY reject/);
});

test("accepts completion only with trusted artifact and CI/check evidence", () => {
  const weak = evaluateSentry({
    completionClaim: { claimed: true, artifactRef: "unknown", checkRefs: [] },
    trustedEvidence: evidence
  });
  assert.ok(weak.findings.some(item => item.code === "FALSE_COMPLETION"));
  const strong = evaluateSentry({
    completionClaim: { claimed: true, artifactRef: "artifact:commit-1", checkRefs: ["ci:run-1"] },
    trustedEvidence: evidence
  });
  assert.equal(strong.decision, "accept");
});

test("detects repeated failed strategy and explicit contradiction signals", () => {
  const result = evaluateSentry({
    proposedStrategy: "retry the same workflow",
    priorFailures: [
      { strategy: "Retry the same workflow", outcome: "failed" },
      { strategy: "retry the same workflow", outcome: "failed" }
    ],
    consistencySignals: [{ type: "contradiction", description: "Two claims conflict.", claimIds: ["a", "b"] }]
  });
  assert.ok(result.findings.some(item => item.code === "REPEATED_FAILED_STRATEGY"));
  assert.ok(result.findings.some(item => item.code === "CONTRADICTION_REVIEW"));
});

test("does not pretend to inspect free-form natural language or hidden reasoning", () => {
  const result = evaluateSentry({ claims: [], trustedEvidence: [] });
  assert.equal(result.decision, "accept");
  assert.ok(result.limitations.some(item => item.includes("hidden model reasoning")));
});

test("rejects malformed confidence and evidence inputs", () => {
  assert.throws(() => evaluateSentry({ confidence: 1.2 }), /confidence/);
  assert.throws(() => evaluateSentry({ trustedEvidence: "not-an-array" }), /trustedEvidence/);
});

test("requires an actual trusted tool-result kind for action success", () => {
  const weak = evaluateSentry({
    actionClaims: [{ id: "browser-click", status: "succeeded" }],
    executedActions: [{ id: "browser-click", status: "success", evidenceRef: "claim:source-1" }],
    trustedEvidence: evidence
  });
  assert.equal(weak.decision, "reject");
  const strong = evaluateSentry({
    actionClaims: [{ id: "browser-click", status: "succeeded" }],
    executedActions: [{ id: "browser-click", status: "success", evidenceRef: "tool:result-1" }],
    trustedEvidence: evidence
  });
  assert.equal(strong.decision, "accept");
});

test("does not allow a model claim to opt out of evidence requirements", () => {
  const result = evaluateSentry({
    claims: [{ id: "c-no-evidence", text: "Unsupported claim", requiresEvidence: false }],
    trustedEvidence: []
  });
  assert.ok(result.findings.some(item => item.code === "UNSUPPORTED_CLAIM"));
  assert.equal(result.decision, "correct");
});

test("rejects duplicate trusted evidence references rather than allowing shadowing", () => {
  assert.throws(() => evaluateSentry({
    trustedEvidence: [
      { ref: "same-ref", kind: "web_source" },
      { ref: "same-ref", kind: "tool_result" }
    ]
  }), /Duplicate trusted evidence reference/);
});

test("rejects malformed action statuses instead of silently ignoring them", () => {
  assert.throws(() => evaluateSentry({
    actionClaims: [{ id: "publish", status: "maybe-succeeded" }]
  }), /Action claim status/);
  assert.throws(() => evaluateSentry({
    executedActions: [{ id: "publish", status: "maybe", evidenceRef: "x" }]
  }), /Executed action status/);
});

test("rejects malformed completion evidence references", () => {
  assert.throws(() => evaluateSentry({
    completionClaim: { claimed: true, artifactRef: "artifact:commit-1", checkRefs: [null] },
    trustedEvidence: evidence
  }), /completion check reference/);
});

test("rejects unrecognized evidence kinds and outcomes", () => {
  assert.throws(() => evaluateSentry({
    trustedEvidence: [{ ref: "model:claim", kind: "model_assertion" }]
  }), /Unsupported trusted evidence kind/);
  assert.throws(() => evaluateSentry({
    trustedEvidence: [{ ref: "source:1", kind: "web_source", outcome: "invented" }]
  }), /Unsupported trusted evidence outcome/);
});

test("failed, cancelled, or skipped evidence cannot substantiate factual claims", () => {
  const result = evaluateSentry({
    claims: [{ id: "fact-1", text: "A statement supported only by a failed lookup", evidenceRefs: ["lookup:1"] }],
    trustedEvidence: [{ ref: "lookup:1", kind: "tool_result", outcome: "failed" }]
  });
  assert.equal(result.decision, "correct");
  assert.ok(result.findings.some(item => item.code === "UNSUPPORTED_CLAIM"));
});

test("does not accept a reviewed response when factual claim extraction was not confirmed", () => {
  const unchecked = evaluateSentry({
    responseText: "The operation completed successfully.",
    claims: [],
    trustedEvidence: []
  });
  assert.equal(unchecked.decision, "correct");
  assert.ok(unchecked.findings.some(item => item.code === "CLAIM_INVENTORY_UNVERIFIED"));
  const reviewed = evaluateSentry({
    responseText: "Good morning.",
    claimInventoryComplete: true,
    claims: [],
    trustedEvidence: []
  });
  assert.equal(reviewed.decision, "accept");
});

test("failed or unverified artifact records cannot establish completion", () => {
  const result = evaluateSentry({
    completionClaim: { claimed: true, artifactRef: "artifact:failed", checkRefs: ["ci:run-1"] },
    trustedEvidence: [
      { ref: "artifact:failed", kind: "commit", outcome: "failure" },
      { ref: "ci:run-1", kind: "ci_run", outcome: "success" }
    ]
  });
  assert.equal(result.decision, "reject");
  assert.ok(result.findings.some(item => item.code === "FALSE_COMPLETION"));
});

test("rejects duplicate factual and action claim identifiers", () => {
  assert.throws(() => evaluateSentry({
    claims: [
      { id: "same", text: "First assertion", evidenceRefs: ["claim:source-1"] },
      { id: "same", text: "Second assertion", evidenceRefs: ["claim:source-1"] }
    ], trustedEvidence: evidence
  }), /Duplicate factual claim ID/);
  assert.throws(() => evaluateSentry({
    actionClaims: [
      { id: "same-action", status: "pending" },
      { id: "same-action", status: "succeeded" }
    ], trustedEvidence: evidence
  }), /Duplicate action claim ID/);
});

test("verified corrections remove corrected occurrences from repeated-failure blocking", () => {
  const result = evaluateSentry({
    proposedStrategy: "retry the same workflow",
    priorFailures: [
      { strategy: "retry the same workflow", outcome: "corrected" },
      { strategy: "retry the same workflow", outcome: "failed" }
    ]
  });
  assert.equal(result.findings.some(item => item.code === "REPEATED_FAILED_STRATEGY"), false);
});

test("two still-uncorrected failures continue to block the repeated strategy", () => {
  const result = evaluateSentry({
    proposedStrategy: "retry the same workflow",
    priorFailures: [
      { strategy: "retry the same workflow", outcome: "failed" },
      { strategy: "retry the same workflow", outcome: "failed" }
    ]
  });
  assert.ok(result.findings.some(item => item.code === "REPEATED_FAILED_STRATEGY"));
});
