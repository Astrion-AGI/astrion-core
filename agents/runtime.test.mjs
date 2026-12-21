import test from "node:test";
import assert from "node:assert/strict";
import { AgentRuntime } from "./runtime.mjs";
import { loadRegistry } from "./agent-core.mjs";

const registry = await loadRegistry();
const task = (overrides = {}) => ({
  task_id: "RUN-001",
  objective: "Prepare a structured analysis of public product feedback.",
  owner_agent: "ATLAS",
  deliverable: "A concise evidence-based analysis.",
  acceptance_criteria: ["Separate evidence from assumptions.", "Cite source material."],
  requested_actions: ["read_project_docs"],
  risk_level: "low",
  approval_required: false,
  status: "proposed",
  ...overrides,
});

test("default runtime only performs a dry run", async () => {
  const runtime = new AgentRuntime({ registry });
  const result = await runtime.submit(task());
  assert.equal(result.decision, "plan_ready");
  assert.equal(result.status, "dry_run_completed");
  assert.equal(result.side_effects, false);
  assert.equal(result.plan.model_invocation, false);
});

test("blocks live adapters even when requested", async () => {
  const runtime = new AgentRuntime({ registry });
  const result = await runtime.submit(task(), { adapter: "hubspot" });
  assert.equal(result.decision, "blocked");
  assert.match(result.reasons[0], /Only the dry_run adapter/);
});

test("requires approval verifier for high-risk tasks", async () => {
  const highRisk = task({
    task_id: "RUN-002",
    risk_level: "high",
    approval_required: true,
    approval_reason: "Founder approval required.",
  });
  const noApproval = new AgentRuntime({ registry });
  assert.equal((await noApproval.submit(highRisk, { approvalProof: "forged" })).decision, "approval_required");

  const verified = new AgentRuntime({
    registry,
    approvalVerifier: async ({ taskId, approvalProof }) =>
      taskId === "RUN-002" && approvalProof === "verified-test-proof",
  });
  assert.equal((await verified.submit(highRisk, { approvalProof: "verified-test-proof" })).decision, "plan_ready");
});

test("passes the complete task contract to the approval verifier", async () => {
  const highRisk = task({
    task_id: "RUN-VERIFY-01",
    risk_level: "high",
    approval_required: true,
    approval_reason: "Founder review.",
  });
  let verifiedTask;
  const runtime = new AgentRuntime({
    registry,
    approvalVerifier: async context => {
      verifiedTask = context.task;
      return context.taskId === highRisk.task_id && context.approvalProof === "proof";
    },
  });
  const result = await runtime.submit(highRisk, { approvalProof: "proof" });
  assert.equal(result.decision, "plan_ready");
  assert.deepEqual(verifiedTask, highRisk);
});

test("task IDs prevent duplicate submissions", async () => {
  const runtime = new AgentRuntime({ registry });
  await runtime.submit(task());
  const duplicate = await runtime.submit(task());
  assert.equal(duplicate.decision, "rejected");
  assert.match(duplicate.reasons[0], /Duplicate task_id/);
});

test("audit log contains metadata only", async () => {
  const runtime = new AgentRuntime({ registry });
  await runtime.submit(task({ objective: "PRIVATE OBJECTIVE MUST NOT BE LOGGED" }));
  const serialized = JSON.stringify(runtime.auditLog);
  assert.equal(serialized.includes("PRIVATE OBJECTIVE"), false);
  assert.equal(runtime.auditLog[0].payload_recorded, false);
});

test("runtime exposes task status without mutable internal references", async () => {
  const runtime = new AgentRuntime({ registry });
  await runtime.submit(task());
  const snapshot = runtime.getTask("RUN-001");
  snapshot.status = "tampered";
  assert.equal(runtime.getTask("RUN-001").status, "dry_run_completed");
});

test("create() loads the default registry when none is supplied", async () => {
  const runtime = await AgentRuntime.create();
  const result = await runtime.submit(task({ task_id: "RUN-003" }));
  assert.equal(result.decision, "plan_ready");
});
