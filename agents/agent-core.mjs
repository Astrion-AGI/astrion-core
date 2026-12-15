import { readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const APPROVAL_ACTIONS = new Set([
  "external_communication",
  "financial_commitment",
  "legal_commitment",
  "sensitive_data_access",
  "production_release",
]);
const HIGH_RISK = new Set(["high", "critical"]);
const CLASSIFICATIONS_REQUIRING_APPROVAL = new Set(["confidential", "restricted"]);
const ALLOWED_STATUSES = new Set([
  "proposed", "in_progress", "blocked", "implemented", "tested", "accepted", "rejected",
]);

const requiredStrings = ["task_id", "objective", "owner_agent", "deliverable"];
const requiredArrays = ["acceptance_criteria", "requested_actions"];

export async function loadRegistry() {
  const here = path.dirname(fileURLToPath(import.meta.url));
  return JSON.parse(await readFile(path.join(here, "agent-registry.json"), "utf8"));
}

function validateTask(task) {
  const errors = [];
  if (!task || typeof task !== "object" || Array.isArray(task)) {
    return ["Task must be an object."];
  }
  for (const key of requiredStrings) {
    if (typeof task[key] !== "string" || !task[key].trim()) errors.push(`${key} must be a non-empty string.`);
  }
  if (typeof task.task_id === "string" && !/^[A-Z0-9][A-Z0-9._-]{2,63}$/.test(task.task_id)) {
    errors.push("task_id has an invalid format.");
  }
  for (const key of requiredArrays) {
    if (!Array.isArray(task[key]) || task[key].length === 0 ||
      task[key].some(value => typeof value !== "string" || !value.trim())) {
      errors.push(`${key} must be a non-empty array of non-empty strings.`);
    }
  }
  if (!Array.isArray(task.acceptance_criteria) ||
      task.acceptance_criteria.some(value => typeof value === "string" && value.trim().length < 5)) {
    errors.push("Each acceptance criterion must contain at least five characters.");
  }
  if (!["low", "medium", "high", "critical"].includes(task.risk_level)) {
    errors.push("risk_level must be low, medium, high or critical.");
  }
  if (typeof task.approval_required !== "boolean") errors.push("approval_required must be boolean.");
  if (task.approval_required && (typeof task.approval_reason !== "string" || !task.approval_reason.trim())) {
    errors.push("approval_reason is required when approval_required is true.");
  }
  if (!ALLOWED_STATUSES.has(task.status)) errors.push("status is invalid.");
  if (task.inputs !== undefined && (!Array.isArray(task.inputs) || task.inputs.some(input =>
    !input || typeof input.description !== "string" ||
    !["public", "internal", "confidential", "restricted"].includes(input.classification)))) {
    errors.push("inputs must contain descriptions and valid data classifications.");
  }
  return errors;
}

/**
 * Produces a permission-checked execution plan. It never invokes a model or tool.
 * approvalGranted must come from a trusted human-approval mechanism, not task data.
 */
export function planTask(task, { registry, approvalGranted = false } = {}) {
  const errors = validateTask(task);
  if (errors.length) return { decision: "rejected", reasons: errors, plan: null };

  if (!registry || !Array.isArray(registry.agents)) {
    return { decision: "rejected", reasons: ["A valid agent registry is required."], plan: null };
  }
  const agent = registry.agents.find(entry => entry.id === task.owner_agent);
  if (!agent) return { decision: "rejected", reasons: ["Unknown owner_agent."], plan: null };

  const executableStatuses = new Set(["documented", "implemented", "tested", "operational"]);
  if (!executableStatuses.has(agent.status)) {
    return { decision: "blocked", reasons: [`Role ${agent.id} is ${agent.status}; proposed roles cannot receive work.`], plan: null };
  }

  const reasons = [];
  for (const action of task.requested_actions) {
    if (!agent.allowed_actions.includes(action)) {
      reasons.push(`Role ${agent.id} is not permitted to perform action: ${action}.`);
    }
    if (agent.prohibited_actions.includes(action)) {
      reasons.push(`Action is explicitly prohibited for role ${agent.id}: ${action}.`);
    }
  }
  if (reasons.length) return { decision: "rejected", reasons, plan: null };

  const mandatoryApprovalActions = task.requested_actions.filter(action => APPROVAL_ACTIONS.has(action));
  const sensitiveInputs = (task.inputs ?? []).filter(input =>
    CLASSIFICATIONS_REQUIRING_APPROVAL.has(input.classification));
  const approvalNeeded = task.approval_required || HIGH_RISK.has(task.risk_level) ||
    mandatoryApprovalActions.length > 0 || sensitiveInputs.length > 0;

  if (HIGH_RISK.has(task.risk_level) && !task.approval_required) {
    return { decision: "rejected", reasons: ["High/critical risk tasks must declare approval_required=true."], plan: null };
  }
  if (approvalNeeded && !approvalGranted) {
    const gateReasons = [];
    if (task.approval_reason) gateReasons.push(task.approval_reason);
    if (mandatoryApprovalActions.length) gateReasons.push("A requested action requires founder approval.");
    if (sensitiveInputs.length) gateReasons.push("Confidential or restricted inputs require explicit approval.");
    if (HIGH_RISK.has(task.risk_level)) gateReasons.push("High/critical risk requires explicit approval.");
    return { decision: "approval_required", reasons: [...new Set(gateReasons)], plan: null };
  }

  return {
    decision: "plan_ready",
    reasons: [],
    plan: {
      task_id: task.task_id,
      assigned_role: agent.id,
      requested_actions: [...task.requested_actions],
      acceptance_criteria: [...task.acceptance_criteria],
      execution_mode: "supervised_plan_only",
      model_invocation: false,
      external_side_effects: false,
    },
  };
}

/** Minimal privacy-conscious audit event: metadata only, never task text or input contents. */
export function createAuditEvent(task, result, timestamp = new Date().toISOString()) {
  return {
    timestamp,
    task_id: typeof task?.task_id === "string" ? task.task_id : null,
    owner_agent: typeof task?.owner_agent === "string" ? task.owner_agent : null,
    decision: result?.decision ?? "unknown",
    reason_count: Array.isArray(result?.reasons) ? result.reasons.length : 0,
    execution_mode: result?.plan?.execution_mode ?? null,
    payload_recorded: false,
  };
}
