import { loadRegistry, planTask, createAuditEvent } from "./agent-core.mjs";

/**
 * Supervised runtime foundation.
 * The default adapter is deliberately dry-run only. No network, model, browser,
 * connector, or external side effect is available in this module.
 */
export class AgentRuntime {
  #registry;
  #tasks = new Map();
  #audit = [];
  #approvalVerifier;

  constructor({ registry, approvalVerifier = async () => false } = {}) {
    this.#registry = registry;
    this.#approvalVerifier = approvalVerifier;
  }

  static async create(options = {}) {
    return new AgentRuntime({ ...options, registry: options.registry ?? await loadRegistry() });
  }

  get auditLog() {
    return this.#audit.map(event => ({ ...event }));
  }

  getTask(taskId) {
    const record = this.#tasks.get(taskId);
    return record ? structuredClone(record) : null;
  }

  listTasks() {
    return [...this.#tasks.values()].map(record => structuredClone(record));
  }

  async submit(task, { adapter = "dry_run", approvalProof = null } = {}) {
    if (adapter !== "dry_run") {
      return { decision: "blocked", reasons: ["Only the dry_run adapter is enabled in this release."], task_id: task?.task_id ?? null };
    }
    if (typeof task?.task_id !== "string" || !task.task_id.trim()) {
      return { decision: "rejected", reasons: ["task_id is required."], task_id: null };
    }
    if (this.#tasks.has(task.task_id)) {
      return { decision: "rejected", reasons: ["Duplicate task_id; task IDs are idempotency keys."], task_id: task.task_id };
    }

    // The verifier receives the complete contract so proofs can be bound to it.
    const approvalGranted = approvalProof !== null &&
      await this.#approvalVerifier({ taskId: task.task_id, task, approvalProof });
    const planned = planTask(task, { registry: this.#registry, approvalGranted });

    const record = {
      task_id: task.task_id,
      decision: planned.decision,
      status: planned.decision === "plan_ready" ? "dry_run_completed" : planned.decision,
      plan: planned.plan,
      reasons: [...planned.reasons],
      adapter,
      side_effects: false,
      created_at: new Date().toISOString(),
    };
    this.#tasks.set(task.task_id, record);
    this.#audit.push(createAuditEvent(task, planned, record.created_at));
    return structuredClone(record);
  }
}

export async function createDefaultRuntime(options = {}) {
  return AgentRuntime.create(options);
}
