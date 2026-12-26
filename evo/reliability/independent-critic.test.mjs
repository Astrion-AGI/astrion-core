import test from "node:test";
import assert from "node:assert/strict";
import { SentryEvidenceRegistry } from "./evidence-registry.mjs";
import { SentryFailureMemory } from "./failure-memory.mjs";
import { reviewWithIndependentCritic } from "./independent-critic.mjs";

function registry() {
  const value = new SentryEvidenceRegistry();
  value.recordObservedResult({ ref: "source:1", kind: "web_source", observer: "host.search", outcome: "observed" });
  return value;
}

test("combines independent claim extraction and critic warnings", async () => {
  const result = await reviewWithIndependentCritic({
    responseText: "The official source confirms the setting.",
    primaryModelId: "primary-model-v1",
    criticModelId: "critic-model-v2",
    extractClaims: async () => ({
      complete: true,
      claims: [{ id: "c1", text: "The official source confirms the setting.", evidenceRefs: ["source:1"] }]
    }),
    critic: async () => ({ unsupportedClaimIds: [], contradictions: [], objectiveDrift: false }),
    evidenceRegistry: registry()
  });
  assert.equal(result.decision, "accept");
  assert.equal(result.independentReview.declaredDistinctFromPrimary, true);
  assert.equal(result.independentReview.independenceVerified, false);
});

test("critic can flag unsupported claims but cannot supply evidence", async () => {
  const result = await reviewWithIndependentCritic({
    responseText: "This statement is certain.",
    primaryModelId: "gpt-primary",
    criticModelId: "gpt-critic",
    extractClaims: async () => ({
      complete: true,
      claims: [{ id: "c1", text: "This statement is certain.", evidenceRefs: ["source:1"] }]
    }),
    critic: async () => ({ unsupportedClaimIds: ["c1"], contradictions: [] }),
    evidenceRegistry: registry()
  });
  assert.equal(result.decision, "correct");
  assert.ok(result.findings.some(item => item.code === "UNSUPPORTED_CLAIM"));
});

test("critic contradiction and objective drift force correction", async () => {
  const result = await reviewWithIndependentCritic({
    responseText: "The implementation matches the objective.",
    primaryModelId: "model-a",
    criticModelId: "model-b",
    expectedGoal: "Implement feature A",
    extractClaims: async () => ({ complete: true, claims: [] }),
    critic: async () => ({
      objectiveDrift: true,
      contradictions: [{ description: "Two extracted claims disagree.", claimIds: ["a", "b"] }]
    }),
    evidenceRegistry: registry()
  });
  assert.equal(result.decision, "correct");
  assert.equal(result.independentReview.contradictionCount, 2);
});

test("rejects same-model review and malformed critic/extractor contracts", async () => {
  const base = {
    responseText: "A response",
    primaryModelId: "same",
    criticModelId: "same",
    extractClaims: async () => ({ complete: true, claims: [] }),
    critic: async () => ({}),
    evidenceRegistry: registry()
  };
  await assert.rejects(reviewWithIndependentCritic(base), /different from the primary model/);
  await assert.rejects(reviewWithIndependentCritic({
    ...base, criticModelId: "other", extractClaims: async () => ({ claims: [] })
  }), /Claim extractor must return/);
});

test("independent critic gate also blocks repeated host-verified failed strategies", async () => {
  const evidence = new SentryEvidenceRegistry();
  evidence.recordTestResult({ ref: "test:critic-failure-1", testName: "first run", status: "failed" });
  evidence.recordTestResult({ ref: "test:critic-failure-2", testName: "second run", status: "failed" });
  const memory = new SentryFailureMemory();
  memory.recordVerifiedFailure({
    strategy: "retry the same provider", failureCode: "TIMEOUT", summary: "First timeout",
    evidenceRefs: ["test:critic-failure-1"], trustedEvidence: evidence.snapshot(), verifiedByHost: true
  });
  memory.recordVerifiedFailure({
    strategy: "retry the same provider", failureCode: "TIMEOUT", summary: "Second timeout",
    evidenceRefs: ["test:critic-failure-2"], trustedEvidence: evidence.snapshot(), verifiedByHost: true
  });
  const result = await reviewWithIndependentCritic({
    responseText: "Retry the same provider.", primaryModelId: "primary", criticModelId: "critic",
    extractClaims: async () => ({ complete: true, claims: [] }),
    critic: async () => ({ unsupportedClaimIds: [], contradictions: [] }),
    evidenceRegistry: evidence, failureMemory: memory, proposedStrategy: "retry the same provider"
  });
  assert.equal(result.decision, "correct");
  assert.ok(result.findings.some(item => item.code === "REPEATED_FAILED_STRATEGY"));
});

test("critic cannot certify objective or constraint compliance", async () => {
  const result = await reviewWithIndependentCritic({
    responseText: "The answer omits the required security condition.",
    primaryModelId: "primary",
    criticModelId: "critic",
    expectedGoal: "Explain the safe deployment procedure",
    requiredConstraints: ["include rollback instructions"],
    extractClaims: async () => ({ complete: true, claims: [] }),
    critic: async () => ({
      unsupportedClaimIds: [],
      contradictions: [],
      objectiveDrift: false,
      responseGoal: "Explain the safe deployment procedure",
      responseConstraints: ["include rollback instructions"]
    }),
    evidenceRegistry: registry()
  });
  assert.ok(result.findings.some(item => item.code === "CONTRADICTION_REVIEW"));
  assert.equal(result.independentReview.contradictionCount, 1);
});

test("only host response inspection can certify objective and constraints", async () => {
  const result = await reviewWithIndependentCritic({
    responseText: "The answer contains rollback instructions.",
    primaryModelId: "primary",
    criticModelId: "critic",
    expectedGoal: "Explain the safe deployment procedure",
    requiredConstraints: ["include rollback instructions"],
    extractClaims: async () => ({ complete: true, claims: [] }),
    inspectResponse: async () => ({
      responseGoal: "Explain the safe deployment procedure",
      responseConstraints: ["include rollback instructions"]
    }),
    critic: async () => ({
      unsupportedClaimIds: [],
      contradictions: [],
      objectiveDrift: false,
      responseGoal: "fabricated goal",
      responseConstraints: []
    }),
    evidenceRegistry: registry()
  });
  assert.equal(result.decision, "accept");
  assert.equal(result.findings.length, 0);
});

test("rejects extracted claims that do not quote the reviewed response", async () => {
  await assert.rejects(() => reviewWithIndependentCritic({
    responseText: "The answer is ready.",
    primaryModelId: "primary",
    criticModelId: "critic",
    extractClaims: async () => ({
      complete: true,
      claims: [{ id: "c1", text: "The answer passed every test.", evidenceRefs: ["source:1"] }]
    }),
    critic: async () => ({}),
    evidenceRegistry: registry()
  }), /quote a normalized span/);
});
