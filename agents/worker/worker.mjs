import { createDefaultRuntime } from "../runtime.mjs";

function toRuntimeTask(row) {
  return {
    tenant_id: row.tenant_id,
    queue_record_id: row.id,
    task_id: row.task_id,
    objective: row.objective,
    owner_agent: row.owner_agent,
    deliverable: row.deliverable,
    acceptance_criteria: row.acceptance_criteria,
    requested_actions: row.requested_actions,
    risk_level: row.risk_level,
    approval_required: row.approval_required,
    ...(row.approval_reason ? { approval_reason: row.approval_reason } : {}),
    status: "proposed",
    inputs: (row.input_refs ?? []).map(ref => ({
      description: typeof ref?.description === "string" ? ref.description : "Referenced input",
      classification: ["public", "internal", "confidential", "restricted"].includes(ref?.classification)
        ? ref.classification : "internal",
    })),
  };
}

/**
 * Claims and evaluates at most one queue item. This creates a plan only:
 * no model invocation, connector action, customer communication or other side effect.
 */
export async function processNextTask({ queue, runtime, workerId }) {
  if (!queue || typeof queue.claimNext !== "function" || typeof queue.finish !== "function") {
    throw new TypeError("A compatible queue client is required.");
  }
  const agentRuntime = runtime ?? await createDefaultRuntime();
  const row = await queue.claimNext(workerId);
  if (!row) return { outcome: "idle" };

  if (typeof row.id !== "string" || typeof row.task_id !== "string") {
    throw new Error("Claimed queue item is missing required identifiers.");
  }

  const planned = await agentRuntime.submit(toRuntimeTask(row), { adapter: "dry_run" });
  const status = planned.status === "dry_run_completed" ? "completed"
    : planned.decision === "approval_required" ? "approval_required"
      : planned.decision === "blocked" ? "blocked"
        : "failed";
  const result = {
    mode: "dry_run",
    external_side_effects: false,
    decision: planned.decision,
    reasons: Array.isArray(planned.reasons) ? planned.reasons.slice(0, 10) : [],
    plan: planned.plan ?? null,
  };
  const failure = status === "failed" ? "task_validation_failed" : null;
  const finished = await queue.finish({
    taskId: row.id,
    workerId,
    status,
    result,
    failure,
  });
  if (!finished) return { outcome: "lease_lost", task_id: row.task_id };
  return { outcome: status, task_id: row.task_id, decision: planned.decision };
}
