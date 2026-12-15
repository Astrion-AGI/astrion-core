import test from "node:test";
import assert from "node:assert/strict";
import { loadRegistry, planTask, createAuditEvent } from "./agent-core.mjs";

const registry = await loadRegistry();
const baseTask = {
  task_id: "TASK-001",
  objective: "Prepare a structured analysis of public product feedback.",
  owner_agent: "ATLAS",
  deliverable: "A concise evidence-based analysis.",
  acceptance_criteria: ["Separate evidence from assumptions.", "Cite source material."],
  requested_actions: ["read_project_docs"],
  risk_level: "low",
  approval_required: false,
  status: "proposed",
};

test("creates a plan for a documented role and permitted action", () => {
  const result = planTask(baseTask, { registry });
  assert.equal(result.decision, "plan_ready");
  assert.equal(result.plan.model_invocation, false);
  assert.equal(result.plan.external_side_effects, false);
});

test("rejects malformed task contracts", () => {
  const result = planTask({ ...baseTask, task_id: "!" }, { registry });
  assert.equal(result.decision, "rejected");
  assert.ok(result.reasons.some(reason => reason.includes("task_id")));
});

test("rejects unknown roles", () => {
  const result = planTask({ ...baseTask, owner_agent: "GHOST" }, { registry });
  assert.equal(result.decision, "rejected");
  assert.ok(result.reasons.includes("Unknown owner_agent."));
});

test("blocks roles that are only proposed", () => {
  const result = planTask({ ...baseTask, owner_agent: "QUANT" }, { registry });
  assert.equal(result.decision, "blocked");
});

test("rejects actions outside the role permission list", () => {
  const result = planTask({ ...baseTask, requested_actions: ["move_money"] }, { registry });
  assert.equal(result.decision, "rejected");
});

test("requires approval for high-risk work", () => {
  const task = { ...baseTask, risk_level: "high", approval_required: true, approval_reason: "Founder review." };
  assert.equal(planTask(task, { registry }).decision, "approval_required");
  assert.equal(planTask(task, { registry, approvalGranted: true }).decision, "plan_ready");
});

test("does not allow task data alone to authorize production release", () => {
  const task = { ...baseTask, owner_agent: "FORGE", requested_actions: ["deploy_production_without_approval", "production_release"] };
  assert.equal(planTask(task, { registry, approvalGranted: true }).decision, "rejected");
});

test("requires approval for restricted data even when task says otherwise", () => {
  const task = { ...baseTask, inputs: [{ description: "Redacted customer file reference", classification: "restricted" }] };
  assert.equal(planTask(task, { registry }).decision, "approval_required");
});

test("audit event excludes task objective and input contents", () => {
  const result = planTask(baseTask, { registry });
  const event = createAuditEvent(baseTask, result);
  assert.equal(event.payload_recorded, false);
  assert.equal("objective" in event, false);
  assert.equal("inputs" in event, false);
});

test("rejects a missing registry", () => {
  assert.equal(planTask(baseTask).decision, "rejected");
});
