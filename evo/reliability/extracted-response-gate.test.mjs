import test from "node:test";
import assert from "node:assert/strict";
import { reviewExtractedResponse, reviewModelDeclaredClaims } from "./extracted-response-gate.mjs";

const trustedEvidence = [{ ref: "source:1", kind: "web_source" }];

test("reviews claims produced by the host-controlled extractor", async () => {
  const result = await reviewExtractedResponse({
    responseText: "The reported fact is supported.",
    trustedEvidence,
    extractClaims: async () => ({
      complete: true,
      claims: [{ id: "fact-1", text: "The reported fact is supported.", evidenceRefs: ["source:1"] }]
    })
  });
  assert.equal(result.extraction.authority, "host_callback");
  assert.equal(result.extraction.complete, true);
  assert.equal(result.evaluation.decision, "accept");
});

test("does not let caller-provided completeness replace extraction", async () => {
  const result = await reviewExtractedResponse({
    responseText: "An unverified claim.",
    claimInventoryComplete: true,
    claims: [],
    trustedEvidence,
    extractClaims: async () => ({
      complete: false,
      claims: [{ id: "fact-1", text: "An unverified claim.", evidenceRefs: [] }]
    })
  });
  assert.equal(result.evaluation.decision, "correct");
  assert.ok(result.evaluation.findings.some(item => item.code === "CLAIM_INVENTORY_UNVERIFIED"));
  assert.ok(result.evaluation.findings.some(item => item.code === "UNSUPPORTED_CLAIM"));
});

test("rejects absent or malformed host extractors", async () => {
  await assert.rejects(() => reviewExtractedResponse({ responseText: "Fact." }), /host-controlled claim extractor/);
  await assert.rejects(() => reviewExtractedResponse({
    responseText: "Fact.",
    extractClaims: async () => ({ complete: "yes", claims: [] })
  }), /explicit completeness result/);
});

test("rejects model-shaped non-array claim inventories", async () => {
  await assert.rejects(() => reviewExtractedResponse({
    responseText: "Fact.",
    extractClaims: async () => ({ complete: true, claims: "all claims" })
  }), /explicit completeness result/);
});

test("keeps incomplete extraction visible even when extracted claims have evidence", async () => {
  const result = await reviewExtractedResponse({
    responseText: "A fact.",
    trustedEvidence,
    extractClaims: async () => ({
      complete: false,
      claims: [{ id: "fact-1", text: "A fact.", evidenceRefs: ["source:1"] }]
    })
  });
  assert.equal(result.evaluation.decision, "correct");
  assert.ok(result.evaluation.findings.some(item => item.code === "CLAIM_INVENTORY_UNVERIFIED"));
});


test("never trusts a model's own claim-inventory completeness assertion", () => {
  const result = reviewModelDeclaredClaims({
    responseText: "A model says its inventory is complete.",
    claims: [{ id: "fact-1", text: "A model says its inventory is complete.", evidenceRefs: ["source:1"] }],
    modelClaimedComplete: true,
    trustedEvidence
  });
  assert.equal(result.extraction.authority, "model_declared_unverified");
  assert.equal(result.extraction.complete, false);
  assert.equal(result.extraction.modelClaimedComplete, true);
  assert.equal(result.evaluation.decision, "correct");
  assert.ok(result.evaluation.findings.some(item => item.code === "CLAIM_INVENTORY_UNVERIFIED"));
});

test("rejects malformed model-declared claim inventories", () => {
  assert.throws(() => reviewModelDeclaredClaims({
    responseText: "Fact.",
    claims: "all claims",
    modelClaimedComplete: true
  }), /must be an array/);
  assert.throws(() => reviewModelDeclaredClaims({
    responseText: "Fact.",
    claims: [],
    modelClaimedComplete: "yes"
  }), /must be a boolean/);
});


test("requires host-extracted claims to quote spans from the reviewed response", async () => {
  await assert.rejects(() => reviewExtractedResponse({
    responseText: "The report says revenue increased.",
    extractClaims: async () => ({
      complete: true,
      claims: [{ id: "fact-1", text: "Revenue doubled last year.", evidenceRefs: ["source:1"] }]
    }),
    trustedEvidence
  }), /quote a text span/);
});

test("accepts normalized whitespace in exact extracted response spans", async () => {
  const result = await reviewExtractedResponse({
    responseText: "Revenue increased by  12 percent.",
    extractClaims: async () => ({
      complete: true,
      claims: [{ id: "fact-1", text: "Revenue increased by 12 percent.", evidenceRefs: ["source:1"] }]
    }),
    trustedEvidence
  });
  assert.equal(result.extraction.complete, true);
  assert.equal(result.evaluation.decision, "accept");
});
