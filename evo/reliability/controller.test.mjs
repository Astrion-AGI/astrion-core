import test from "node:test";
import assert from "node:assert/strict";
import {
  createReliabilityState,
  recordAttempt,
  validateCompletion,
  getCommunicationRules
} from "./controller.mjs";

test("preserves the objective and constraints", () => {
  const state = createReliabilityState({ goal: "Ship the reliability gate", constraints: ["No paid services", "Do not deploy"] });
  assert.equal(state.goal, "Ship the reliability gate");
  assert.deepEqual(state.constraints, ["No paid services", "Do not deploy"]);
  assert.equal(state.status, "active");
});

test("rejects empty goals and invalid attempt limits", () => {
  assert.throws(() => createReliabilityState({ goal: " " }), /goal/);
  assert.throws(() => createReliabilityState({ goal: "test", maxAttempts: 99 }), /maxAttempts/);
});

test("requires independent evidence before marking an attempt successful", () => {
  const state = createReliabilityState({ goal: "Run tests" });
  assert.throws(() => recordAttempt(state, { strategy: "run tests", outcome: "succeeded" }), /verifiable evidence/);
});

test("reports verified completion only with an artifact and checks", () => {
  const weak = validateCompletion({ goal: "Build it", result: "Done", evidence: { verified: true, artifact: "commit abc" } });
  assert.equal(weak.complete, false);
  const strong = validateCompletion({
    goal: "Build it", result: "Controller added",
    evidence: { verified: true, artifact: "commit abc", checks: ["node --test passed"] }
  });
  assert.equal(strong.complete, true);
  assert.equal(strong.status, "verified");
});

test("forces a strategy change after repeating the same failed approach", () => {
  let state = createReliabilityState({ goal: "Fix CI" });
  state = recordAttempt(state, { strategy: "rerun same workflow", outcome: "failed" });
  state = recordAttempt(state, { strategy: " RERUN   SAME WORKFLOW ", outcome: "failed" });
  assert.equal(state.directive, "change_strategy");
  assert.equal(state.status, "active");
});

test("stops on a concrete blocker and prevents more attempts", () => {
  let state = createReliabilityState({ goal: "Connect provider" });
  state = recordAttempt(state, { strategy: "check provider config", outcome: "blocked", note: "Missing protected secret." });
  assert.equal(state.status, "blocked");
  assert.equal(state.directive, "report_concrete_blocker");
  assert.throws(() => recordAttempt(state, { strategy: "retry", outcome: "failed" }), /active reliability state/);
});

test("stops at the configured attempt limit", () => {
  let state = createReliabilityState({ goal: "Investigate", maxAttempts: 2 });
  state = recordAttempt(state, { strategy: "approach one", outcome: "failed" });
  state = recordAttempt(state, { strategy: "approach two", outcome: "failed" });
  assert.equal(state.status, "blocked");
  assert.equal(state.directive, "stop_attempt_limit");
});

test("exposes concise communication rules", () => {
  const rules = getCommunicationRules();
  assert.ok(rules.some(rule => rule.includes("direct evidence")));
  assert.ok(rules.some(rule => rule.includes("progress narration")));
});
