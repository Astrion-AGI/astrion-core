import test from "node:test";
import assert from "node:assert/strict";
import { SentryEvidenceRegistry } from "./evidence-registry.mjs";
import { SentryFailureMemory } from "./failure-memory.mjs";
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
    claims: [{ id: "c1", text: "The official documentation confirms the setting.", evidenceRefs: ["source:official"] }],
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

test("response gate blocks strategies repeated in host-verified failure memory", () => {
  const registry = new SentryEvidenceRegistry();
  registry.recordCheckResult({ ref: "check:timeout", checkName: "provider-timeout", status: "failed" });
  registry.recordTestResult({ ref: "test:retry", testName: "provider-retry", status: "failed" });
  const memory = new SentryFailureMemory();
  memory.recordVerifiedFailure({
    strategy: "retry same provider", failureCode: "TIMEOUT", summary: "Provider timed out",
    evidenceRefs: ["check:timeout"], trustedEvidence: registry.snapshot(), verifiedByHost: true
  });
  memory.recordVerifiedFailure({
    strategy: "retry same provider", failureCode: "RETRY_LOOP", summary: "Retry loop repeated",
    evidenceRefs: ["test:retry"], trustedEvidence: registry.snapshot(), verifiedByHost: true
  });
  const result = reviewModelResponse({
    responseText: "I will retry the same provider again.",
    claimInventoryComplete: true, claims: [],
    proposedStrategy: "retry same provider", failureMemory: memory,
    evidenceRegistry: registry
  });
  assert.equal(result.decision, "correct");
  assert.ok(result.findings.some(item => item.code === "REPEATED_FAILED_STRATEGY"));
});

test("host response gate rejects extracted claims absent from reviewed text", () => {
  assert.throws(() => reviewModelResponse({
    responseText: "The report is ready.",
    claimInventoryComplete: true,
    claims: [{ id: "invented", text: "The report passed every security test.", evidenceRefs: ["source:official"] }],
    evidenceRegistry: registryWithSource()
  }), /quote a normalized span/);
});

test("host response gate normalizes whitespace when binding claims to response text", () => {
  const result = reviewModelResponse({
    responseText: "The report passed  all required checks.",
    claimInventoryComplete: true,
    claims: [{ id: "c1", text: "The report passed all required checks.", evidenceRefs: ["source:official"] }],
    evidenceRegistry: registryWithSource()
  });
  assert.equal(result.decision, "accept");
});
