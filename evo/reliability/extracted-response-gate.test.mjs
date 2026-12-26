import test from "node:test";
import assert from "node:assert/strict";
import { reviewExtractedResponse } from "./extracted-response-gate.mjs";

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
