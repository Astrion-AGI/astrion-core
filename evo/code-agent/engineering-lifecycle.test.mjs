import test from "node:test";
import assert from "node:assert/strict";
import { advanceEngineeringTask, ENGINEERING_LIFECYCLE_POLICY } from "./engineering-lifecycle.mjs";
import { createEngineeringTask } from "./engineering-orchestrator.mjs";
const owner = "00000000-0000-4000-8000-000000000001", baseSha = "a".repeat(40);
const now = Date.parse("2026-12-25T12:00:00.000Z");
const proposal = { objective: "Add a safe lifecycle fixture.", files: [{ path: "evo/code-agent/lifecycle-fixture.mjs", operation: "create", content: "export const ready = true;\n" }] };
const plan = [
  { id: "inspect", kind: "inspect", description: "Inspect the pinned repository sources." },
  { id: "generate", kind: "code_generate", description: "Prepare an exact source-bound proposal." },
  { id: "test", kind: "test", description: "Run the fixed sandboxed test suites." }
];
function fixture(state = "queued", overrides = {}) {
  const task = { ...createEngineeringTask({ taskId: "task-lifecycle-0001", objective: "Build a reliable E.V.O. task lifecycle.", requestedBy: owner, repository: "Astrion-AGI/astrion-core", baseRef: "feat/astrion-racing-foundation", baseSha, createdAt: new Date(now - 1000).toISOString() }), state, ...overrides };
  if (state !== "queued") task.events = [{ revision: task.revision, from: state === "inspecting" ? "queued" : "inspecting", to: state, actor: "fixture", message: "fixture state", at: new Date(now - 500).toISOString() }];
  const current = { snapshot: task, revision: task.revision };
  const store = { saves: [], async save(next, expectedRevision) {
    assert.equal(expectedRevision, current.revision); assert.equal(next.revision, expectedRevision + 1);
    current.snapshot = next; current.revision = next.revision; this.saves.push(next); return current;
  }, get current() { return current; } };
  return { task, store };
}
test("advances queued work to inspection with one durable revision and no provider", async () => {
  const { task, store } = fixture();
  const result = await advanceEngineeringTask({ stored: { snapshot: task, revision: task.revision }, store, now });
  assert.equal(result.task.state, "inspecting"); assert.equal(result.revision, task.revision + 1); assert.equal(store.saves.length, 1);
});
test("pins inspection evidence to the registered base commit before planning", async () => {
  const { task, store } = fixture("inspecting");
  const result = await advanceEngineeringTask({ stored: { snapshot: task, revision: task.revision }, store, now,
    inspectRepository: async ({ task: input }) => ({ baseSha: input.baseSha, summary: "Inspected task scope.", relevantFiles: ["evo/code-agent/engineering-orchestrator.mjs"] }) });
  assert.equal(result.task.state, "planning"); assert.equal(result.task.result.inspection.baseSha, baseSha);
});
test("rejects inspection evidence from a different base commit", async () => {
  const { task, store } = fixture("inspecting");
  const result = await advanceEngineeringTask({ stored: { snapshot: task, revision: task.revision }, store, now,
    inspectRepository: async () => ({ baseSha: "b".repeat(40), summary: "wrong base", relevantFiles: [] }) });
  assert.equal(result.task.state, "blocked");
  assert.equal(result.task.result.lifecyclePause.reason, "inspection_evidence_invalid");
  assert.equal(store.saves.length, 1);
});
test("builds a deterministic plan without invoking a model provider", async () => {
  const { task, store } = fixture("planning", { result: { inspection: { baseSha, summary: "Reviewed", relevantFiles: [] } } });
  const result = await advanceEngineeringTask({ stored: { snapshot: task, revision: task.revision }, store, now, generatePlan: async () => plan });
  assert.equal(result.task.plan.length, 3); assert.equal(result.task.plan[1].requiresApproval, true);
});
test("waits for explicit zero-cost provider confirmation before any proposal call", async () => {
  const { task, store } = fixture("planning", { plan, result: { inspection: { baseSha, summary: "Reviewed", relevantFiles: [] } } });
  let reads = 0, proposals = 0;
  const result = await advanceEngineeringTask({ stored: { snapshot: task, revision: task.revision }, store, now, provider: "groq",
    freeProviderConfirmed: false, estimatedCostUsd: 0, readSnapshots: async () => { reads++; return []; }, generateProposal: async () => { proposals++; return proposal; } });
  assert.equal(result.advanced, true); assert.equal(result.task.state, "blocked");
  assert.equal(result.task.result.lifecyclePause.reason, "free_provider_and_zero_cost_not_verified");
  assert.equal(reads, 0); assert.equal(proposals, 0); assert.equal(store.saves.length, 1);
});
test("creates a proposal only after explicit zero-cost provider confirmation, then waits for owner approval", async () => {
  const { task, store } = fixture("planning", { plan, result: { inspection: { baseSha, summary: "Reviewed", relevantFiles: ["evo/code-agent/engineering-orchestrator.mjs"] } } });
  let proposalCalls = 0;
  const generated = await advanceEngineeringTask({ stored: { snapshot: task, revision: task.revision }, store, now,
    provider: "groq", freeProviderConfirmed: true, estimatedCostUsd: 0,
    readSnapshots: async ({ paths }) => [{ path: paths[0], sha: "b".repeat(40), content: "export const old = true;\n" }],
    generateProposal: async () => { proposalCalls++; return proposal; } });
  assert.equal(proposalCalls, 1); assert.match(generated.task.proposalHash, /^[a-f0-9]{64}$/);
  const awaiting = await advanceEngineeringTask({ stored: generated, store, now });
  assert.equal(awaiting.task.state, "awaiting_approval"); assert.equal(awaiting.task.proposalHash, generated.task.proposalHash);
});
test("does not exceed the repair attempt limit", async () => {
  const { task, store } = fixture("repairing", { result: { repairAttempt: 2, testOutput: "failure" } });
  const result = await advanceEngineeringTask({ stored: { snapshot: task, revision: task.revision }, store, now });
  assert.equal(result.advanced, true); assert.equal(result.task.state, "blocked");
  assert.equal(result.task.result.lifecyclePause.reason, "repair_attempt_limit_reached"); assert.equal(store.saves.length, 1);
});
test("does not take over execution, testing, review or terminal owner states", async () => {
  const { task, store } = fixture("queued");
  const result = await advanceEngineeringTask({ stored: { snapshot: { ...task, state: "awaiting_approval" }, revision: task.revision }, store, now });
  assert.equal(result.advanced, false); assert.equal(result.requiresOwner, true);
});
test("publishes a strictly bounded no-write lifecycle contract", () => {
  assert.equal(ENGINEERING_LIFECYCLE_POLICY.advancesPerInvocation, 1);
  assert.equal(ENGINEERING_LIFECYCLE_POLICY.codeProposalRequiresConfirmedZeroCostProvider, true);
  assert.equal(ENGINEERING_LIFECYCLE_POLICY.pausesRequireOwnerRequeue, true);
  assert.equal(ENGINEERING_LIFECYCLE_POLICY.codeWrites, false); assert.equal(ENGINEERING_LIFECYCLE_POLICY.merges, false);
  assert.equal(ENGINEERING_LIFECYCLE_POLICY.deployments, false);
});

test("routes bounded repairs through a fresh proposal instead of re-approving the stale proposal", async () => {
  const { task, store } = fixture("repairing", {
    plan,
    proposal,
    proposalHash: "c".repeat(64),
    result: { repairAttempt: 0, testOutput: "AssertionError: expected 2 but got 1" }
  });
  const staged = await advanceEngineeringTask({ stored: { snapshot: task, revision: task.revision }, store, now });
  assert.equal(staged.task.state, "planning");
  assert.equal(staged.task.result.repairPending, true);
  let repairs = 0;
  const repaired = await advanceEngineeringTask({
    stored: staged, store, now, provider: "groq", freeProviderConfirmed: true, estimatedCostUsd: 0,
    readSnapshots: async () => [{ path: "evo/code-agent/lifecycle-fixture.mjs", sha: "d".repeat(40), content: "export const ready = false;\\n" }],
    generateRepairProposal: async input => {
      repairs++;
      assert.equal(input.attempt, 1);
      assert.match(input.testOutput, /AssertionError/);
      return { objective: "Repair the failing lifecycle fixture.", files: [{ path: "evo/code-agent/lifecycle-fixture.mjs", operation: "update", expectedSha: "d".repeat(40), content: "export const ready = true;\\n" }] };
    }
  });
  assert.equal(repairs, 1);
  assert.equal(repaired.task.result.repairAttempt, 1);
  assert.equal(repaired.task.result.repairPending, false);
  assert.notEqual(repaired.task.proposalHash, "c".repeat(64));
  const awaiting = await advanceEngineeringTask({ stored: repaired, store, now });
  assert.equal(awaiting.task.state, "awaiting_approval");
});

test("blocks and persists provider failures instead of retrying them on every scheduled wake", async () => {
  const { task, store } = fixture("planning", {
    plan,
    result: { inspection: { baseSha, summary: "Reviewed", relevantFiles: ["evo/code-agent/engineering-orchestrator.mjs"] } }
  });
  const result = await advanceEngineeringTask({
    stored: { snapshot: task, revision: task.revision }, store, now,
    provider: "groq", freeProviderConfirmed: true, estimatedCostUsd: 0,
    readSnapshots: async () => [{ path: "evo/code-agent/engineering-orchestrator.mjs", sha: "d".repeat(40), content: "export const ready = true;\\n" }],
    generateProposal: async () => { throw new Error("provider quota unavailable"); }
  });
  assert.equal(result.task.state, "blocked");
  assert.equal(result.task.result.lifecyclePause.reason, "proposal_generation_failed");
  assert.match(result.task.result.lifecyclePause.details.failure, /quota unavailable/);
  assert.equal(store.saves.length, 1);
});
