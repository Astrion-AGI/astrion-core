import test from "node:test";
import assert from "node:assert/strict";
import { SentryRuntime } from "../reliability/runtime.mjs";
import { recordBrowserActionOutcome } from "./sentry-outcomes.mjs";

test("browser action success is recorded as trusted host evidence", () => {
  const runtime = new SentryRuntime();
  const result = recordBrowserActionOutcome(runtime, { strategy: "click:Open details", outcome: "success" });
  assert.equal(result.recorded, true);
  assert.equal(result.outcome, "success");
  const evidence = runtime.evidenceRegistry.auditSnapshot().find(item => item.ref === result.evidenceRef);
  assert.equal(evidence.kind, "action_result");
  assert.equal(evidence.outcome, "success");
  assert.equal(evidence.observer, "evo-browser-agent");
  assert.equal(runtime.failureMemory.size, 0);
});

test("two distinct host-observed browser failures create a repeated-strategy block", () => {
  const runtime = new SentryRuntime();
  const first = recordBrowserActionOutcome(runtime, { strategy: "click:Open details", outcome: "failed" });
  const second = recordBrowserActionOutcome(runtime, { strategy: "click:Open details", outcome: "failed" });
  assert.equal(first.occurrences, 1);
  assert.equal(first.blockedAfterRepeatedFailure, false);
  assert.equal(second.occurrences, 2);
  assert.equal(second.blockedAfterRepeatedFailure, true);
  assert.notEqual(first.evidenceRef, second.evidenceRef);
  const review = runtime.review({ responseText: "Open details", claimInventoryComplete: true, claims: [], proposedStrategy: "click:Open details" });
  assert.equal(review.decision, "correct");
  assert.ok(review.findings.some(item => item.code === "REPEATED_FAILED_STRATEGY"));
});

test("does not accept unattempted or malformed browser outcomes as evidence", () => {
  const runtime = new SentryRuntime();
  assert.throws(() => recordBrowserActionOutcome(runtime, { strategy: "click:Open details", outcome: "cancelled" }), /must be success or failed/);
  assert.throws(() => recordBrowserActionOutcome({}, { strategy: "click:Open details", outcome: "failed" }), /runtime is required/);
  assert.equal(runtime.evidenceRegistry.size, 0);
  assert.equal(runtime.failureMemory.size, 0);
});

test("browser SENTRY failure history survives a trusted runtime snapshot restore", () => {
  const runtime = new SentryRuntime();
  recordBrowserActionOutcome(runtime, { strategy: "open_link:Learn more", outcome: "failed" });
  recordBrowserActionOutcome(runtime, { strategy: "open_link:Learn more", outcome: "failed" });
  const restored = SentryRuntime.restore({ snapshot: JSON.parse(JSON.stringify(runtime.snapshot())), verifiedByHost: true });
  const result = restored.review({
    responseText: "Open Learn more",
    claimInventoryComplete: true,
    claims: [],
    proposedStrategy: "open_link:Learn more"
  });
  assert.equal(result.decision, "correct");
  assert.ok(result.findings.some(item => item.code === "REPEATED_FAILED_STRATEGY"));
});

test("a later verified browser success records a correction against prior failures", () => {
  const runtime = new SentryRuntime();
  recordBrowserActionOutcome(runtime, { strategy: "click:Save draft", outcome: "failed" });
  const success = recordBrowserActionOutcome(runtime, { strategy: "click:Save draft", outcome: "success" });
  assert.equal(success.corrections.length, 1);
  assert.equal(success.corrections[0].correctionCount, 1);
  const [lesson] = runtime.failureMemory.findRepeatedStrategy("click:Save draft");
  assert.equal(lesson.occurrenceCount, 1);
  assert.equal(lesson.correctionCount, 1);
  assert.ok(lesson.correctionEvidenceRefs.includes(success.evidenceRef));
});
