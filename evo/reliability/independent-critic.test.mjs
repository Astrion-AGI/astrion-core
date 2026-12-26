import test from "node:test";
import assert from "node:assert/strict";
import { SentryEvidenceRegistry } from "./evidence-registry.mjs";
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
  assert.equal(result.independentReview.separateFromPrimary, true);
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
  }), /claim extractor must return/);
});
