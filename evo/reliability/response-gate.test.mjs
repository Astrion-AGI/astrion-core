import test from "node:test";
import assert from "node:assert/strict";
import { SentryEvidenceRegistry } from "./evidence-registry.mjs";
import { reviewModelResponse, assertModelResponseAcceptable } from "./response-gate.mjs";

function registryWithSource() {
  const registry = new SentryEvidenceRegistry();
  registry.recordObservedResult({
    ref: "source:official", kind: "web_source", observer: "host.web_search", outcome: "observed"
  });
  return registry;
}

test("reviews a response using only host-controlled evidence", () => {
  const registry = registryWithSource();
  const result = reviewModelResponse({
    responseText: "The official documentation confirms the setting.",
    claimInventoryComplete: true,
    claims: [{ id: "c1", text: "The documentation confirms the setting.", evidenceRefs: ["source:official"] }],
    evidenceRegistry: registry
  });
  assert.equal(result.decision, "accept");
});

test("blocks a response whose claim inventory is not independently complete", () => {
  const result = reviewModelResponse({
    responseText: "Everything is finished.",
    claims: [],
    evidenceRegistry: registryWithSource()
  });
  assert.equal(result.decision, "correct");
  assert.ok(result.findings.some(item => item.code === "CLAIM_INVENTORY_UNVERIFIED"));
});

test("blocks false completion even when the model supplies plausible references", () => {
  const registry = registryWithSource();
  assert.throws(() => assertModelResponseAcceptable({
    responseText: "The project is complete.",
    claimInventoryComplete: true,
    claims: [],
    completionClaim: { claimed: true, artifactRef: "invented:commit", checkRefs: ["invented:ci"] },
    evidenceRegistry: registry
  }), /FALSE_COMPLETION/);
});

test("does not accept evidence arrays supplied by model output in place of host registry", () => {
  assert.throws(() => reviewModelResponse({
    responseText: "I checked it.",
    claimInventoryComplete: true,
    trustedEvidence: [{ ref: "fake", kind: "tool_result" }]
  }), /host-controlled SENTRY evidence registry/);
});

test("requires actual response text before evaluation", () => {
  assert.throws(() => reviewModelResponse({
    claimInventoryComplete: true,
    evidenceRegistry: registryWithSource()
  }), /completed model response is required/);
});
