import test from "node:test";
import assert from "node:assert/strict";
import { SentryEvidenceRegistry } from "./evidence-registry.mjs";
import { evaluateSentry } from "./sentry.mjs";

test("records actual tool results and CI observations for SENTRY", () => {
  const registry = new SentryEvidenceRegistry();
  registry.recordToolResult({ ref: "tool:1", toolName: "github.fetch_file", status: "success" });
  registry.recordCiRun({ ref: "ci:1", workflow: "SENTRY tests", conclusion: "success" });
  registry.recordArtifact({ ref: "artifact:1", artifactType: "git commit", verifiedByHost: true });
  const result = evaluateSentry({
    actionClaims: [{ id: "read-file", status: "succeeded" }],
    executedActions: [{ id: "read-file", status: "success", evidenceRef: "tool:1" }],
    completionClaim: { claimed: true, artifactRef: "artifact:1", checkRefs: ["ci:1"] },
    trustedEvidence: registry.snapshot()
  });
  assert.equal(result.decision, "accept");
  assert.equal(registry.size, 3);
});

test("registry refuses model-controlled or unsupported evidence categories", () => {
  const registry = new SentryEvidenceRegistry();
  assert.throws(() => registry.recordObservedResult({
    ref: "fake:1", kind: "model_assertion", observer: "model", outcome: "success"
  }), /Model-authored evidence cannot be registered/);
  assert.throws(() => registry.recordArtifact({
    ref: "artifact:unverified", artifactType: "commit", verifiedByHost: false
  }), /host-side verification/);
});

test("evidence references are immutable and cannot be shadowed", () => {
  const registry = new SentryEvidenceRegistry();
  registry.recordToolResult({ ref: "tool:1", toolName: "browser", status: "success" });
  assert.throws(() => registry.recordCiRun({
    ref: "tool:1", workflow: "fake", conclusion: "success"
  }), /immutable and unique/);
  assert.equal(registry.snapshot()[0].kind, "tool_result");
});

test("failed CI is preserved as evidence but cannot verify completion", () => {
  const registry = new SentryEvidenceRegistry();
  registry.recordCiRun({ ref: "ci:failed", workflow: "tests", conclusion: "failure" });
  registry.recordArtifact({ ref: "artifact:1", artifactType: "commit", verifiedByHost: true });
  const result = evaluateSentry({
    completionClaim: { claimed: true, artifactRef: "artifact:1", checkRefs: ["ci:failed"] },
    trustedEvidence: registry.snapshot()
  });
  assert.equal(result.decision, "reject");
  assert.ok(result.findings.some(item => item.code === "FALSE_COMPLETION"));
});

test("failed tool results and unrelated evidence kinds cannot certify successful actions", () => {
  const registry = new SentryEvidenceRegistry();
  registry.recordToolResult({ ref: "tool:failed", toolName: "browser.click", status: "failed" });
  registry.recordObservedResult({ ref: "source:1", kind: "web_source", observer: "browser.search", outcome: "observed" });
  const failed = evaluateSentry({
    actionClaims: [{ id: "click", status: "succeeded" }],
    executedActions: [{ id: "click", status: "success", evidenceRef: "tool:failed" }],
    trustedEvidence: registry.snapshot()
  });
  const unrelated = evaluateSentry({
    actionClaims: [{ id: "click", status: "succeeded" }],
    executedActions: [{ id: "click", status: "success", evidenceRef: "source:1" }],
    trustedEvidence: registry.snapshot()
  });
  assert.equal(failed.decision, "reject");
  assert.equal(unrelated.decision, "reject");
});

test("registry rejects arbitrary evidence outcome strings", () => {
  const registry = new SentryEvidenceRegistry();
  assert.throws(() => registry.recordObservedResult({
    ref: "source:bad", kind: "web_source", observer: "host", outcome: "model-says-verified"
  }), /Unsupported trusted evidence outcome/);
});

test("registry refuses model-authored observers even for otherwise allowed evidence kinds", () => {
  const registry = new SentryEvidenceRegistry();
  assert.throws(() => registry.recordObservedResult({
    ref: "source:model", kind: "web_source", observer: "assistant", outcome: "observed"
  }), /Model-authored evidence cannot be registered/);
});

test("records test and check outcomes with strict success states", () => {
  const registry = new SentryEvidenceRegistry();
  registry.recordTestResult({ ref: "test:1", testName: "node test suite", status: "success" });
  registry.recordCheckResult({ ref: "check:1", checkName: "type check", status: "failed" });
  assert.deepEqual(registry.snapshot().map(item => item.outcome), ["success", "failed"]);
  assert.throws(() => registry.recordTestResult({
    ref: "test:2", testName: "node test suite", status: "maybe"
  }), /Test result status/);
});


test("evidence timestamps are host-assigned and cannot be caller-forged", () => {
  const registry = new SentryEvidenceRegistry();
  const record = registry.recordObservedResult({
    ref: "test:timestamp", kind: "test_result", observer: "host test runner",
    outcome: "success", recordedAt: "2000-01-01T00:00:00.000Z"
  });
  assert.notEqual(record.recordedAt, "2000-01-01T00:00:00.000Z");
  assert.ok(Number.isFinite(Date.parse(record.recordedAt)));
});

test("host evidence timestamps survive authenticated snapshot restoration", () => {
  const registry = new SentryEvidenceRegistry();
  const original = registry.recordTestResult({
    ref: "test:restore-time", testName: "host test runner", status: "success"
  });
  const restored = SentryEvidenceRegistry.restore({
    records: registry.auditSnapshot(), verifiedByHost: true
  });
  assert.equal(restored.auditSnapshot()[0].recordedAt, original.recordedAt);
});
