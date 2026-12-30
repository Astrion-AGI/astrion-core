/**
 * E.V.O. Autonomous Engineering Kernel
 *
 * Deterministic governance for unattended engineering runs. This module does
 * not execute tools, call models, access the network, or grant credentials.
 * Every worker must consult it before taking a step.
 */

const TASK_STATES = new Set([
  "queued", "inspecting", "planning", "awaiting_approval", "executing",
  "testing", "repairing", "ready_for_review", "blocked", "failed", "cancelled"
]);

const ACTIONS = Object.freeze({
  inspect_repository: "automatic",
  read_repository_file: "automatic",
  run_fixed_tests: "automatic",
  generate_plan: "automatic",
  generate_code_proposal: "free_model_only",
  generate_repair_proposal: "free_model_only",
  create_isolated_branch: "automatic",
  write_isolated_worktree: "exact_code_approval",
  commit_and_publish_pull_request: "publish_approval",
  merge_pull_request: "forbidden",
  deploy: "forbidden",
  send_external_message: "forbidden",
  submit_external_form: "forbidden",
  spend_money: "forbidden",
  modify_secret: "forbidden",
  modify_permissions: "forbidden",
  delete_file: "forbidden",
  install_dependency: "forbidden",
  modify_ci_workflow: "forbidden"
});

const FREE_PROVIDERS = new Set(["groq", "gemini"]);

const ACTION_STATES = Object.freeze({
  inspect_repository: new Set(["queued", "inspecting", "blocked", "failed"]),
  read_repository_file: new Set(["inspecting", "planning", "repairing"]),
  run_fixed_tests: new Set(["testing"]),
  generate_plan: new Set(["inspecting", "planning"]),
  generate_code_proposal: new Set(["planning"]),
  generate_repair_proposal: new Set(["repairing"]),
  create_isolated_branch: new Set(["executing"])
});

const SAFE_RETRY_ACTIONS = new Set([
  "inspect_repository", "read_repository_file"
]);

const DEFAULT_LIMITS = Object.freeze({
  maxTasksPerRun: 1,
  maxRuntimeMs: 240_000,
  maxModelCallsPerTask: 3,
  maxRepairAttempts: 2,
  maxChangedFiles: 20,
  maxFileBytes: 200_000,
  maxTaskBytes: 1_000_000,
  maxEstimatedCostUsd: 0,
  maxRetries: 3,
  retryBaseMs: 5_000,
  retryMaxMs: 60_000
});

function nonEmpty(value, label, max = 1000) {
  if (typeof value !== "string" || !value.trim() || value.trim().length > max) {
    throw new Error(label + " is missing or invalid.");
  }
  return value.trim();
}

function safeSlug(value) {
  return typeof value === "string" && /^[a-z0-9][a-z0-9-]{7,63}$/.test(value);
}

function isPlainRecord(value) {
  if (value === null || typeof value !== "object" || Array.isArray(value)) return false;
  try {
    const prototype = Object.getPrototypeOf(value);
    return prototype === Object.prototype || prototype === null;
  } catch {
    return false;
  }
}

export function createAutonomyMission(input = {}) {
  const missionId = nonEmpty(input.missionId, "Mission ID", 64);
  if (!safeSlug(missionId)) throw new Error("Mission ID must be a lowercase slug of 8–64 characters.");
  const repository = nonEmpty(input.repository, "Repository", 200);
  if (!/^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/.test(repository)) throw new Error("Repository must use owner/name form.");
  if (repository !== "Astrion-AGI/astrion-core") throw new Error("Autonomous engineering is restricted to the configured ASTRION repository.");
  const baseRef = nonEmpty(input.baseRef, "Base ref", 120);
  if (!/^[A-Za-z0-9._/-]+$/.test(baseRef) || baseRef.includes("..") || baseRef.startsWith("-")) {
    throw new Error("Base ref is unsafe.");
  }
  const objective = nonEmpty(input.objective, "Mission objective", 2000);
  return Object.freeze({
    schemaVersion: 1,
    missionId,
    repository,
    baseRef,
    objective,
    allowedRoots: Object.freeze(["agents/", "evo/", "product/", "research/", "prototype/"]),
    limits: DEFAULT_LIMITS,
    externalActions: Object.freeze({
      createPullRequest: "requires separate explicit owner approval",
      merge: "forbidden",
      deploy: "forbidden",
      externalCommunication: "forbidden",
      spending: "forbidden",
      secretOrPermissionChanges: "forbidden"
    })
  });
}

function validApproval(approval, { scope, taskHash, requestedBy, taskBaseRef, taskBaseSha, now }) {
  return Boolean(
    approval &&
    approval.scope === scope &&
    approval.taskHash === taskHash &&
    typeof taskHash === "string" && /^[a-f0-9]{64}$/.test(taskHash) &&
    approval.approvedBy === requestedBy &&
    typeof requestedBy === "string" && requestedBy.length > 0 &&
    approval.baseRef === taskBaseRef &&
    approval.baseSha === taskBaseSha &&
    typeof taskBaseSha === "string" && /^[a-f0-9]{40}$/i.test(taskBaseSha) &&
    Number.isFinite(approval.expiresAt) &&
    approval.consumed === true &&
    typeof approval.consumedAt === "string" &&
    Number.isFinite(Date.parse(approval.consumedAt)) &&
    Date.parse(approval.consumedAt) <= now &&
    Date.parse(approval.consumedAt) < approval.expiresAt
  );
}

/**
 * Return a fail-closed authorization decision. "allow" means the policy
 * permits the worker to proceed; it is not proof that the action succeeded.
 */
export function evaluateAutonomyAction({
  action,
  mission,
  task,
  approval = null,
  provider = null,
  freeProviderConfirmed = false,
  estimatedCostUsd = 0,
  now = Date.now()
} = {}) {
  if (!isPlainRecord(mission) || !isPlainRecord(task) ||
      (approval !== null && !isPlainRecord(approval)) ||
      mission.schemaVersion !== 1 || mission.repository !== "Astrion-AGI/astrion-core" ||
      task.repository !== mission.repository || task.baseRef !== mission.baseRef ||
      !Array.isArray(mission.allowedRoots) || Object.getPrototypeOf(mission.allowedRoots) !== Array.prototype ||
      mission.allowedRoots.join("|") !== "agents/|evo/|product/|research/|prototype/" ||
      !TASK_STATES.has(task.state)) {
    return { decision: "deny", reason: "invalid_mission_or_task" };
  }
  const policy = ACTIONS[action];
  if (!policy) return { decision: "deny", reason: "unknown_action" };
  if (policy === "forbidden") return { decision: "deny", reason: "action_forbidden_by_standing_policy" };

  if (policy === "automatic") {
    if (!ACTION_STATES[action]?.has(task.state)) {
      return { decision: "deny", reason: "action_not_valid_for_task_state" };
    }
    if (action === "create_isolated_branch") {
      if (typeof task.taskId !== "string" || !safeSlug(task.taskId)) {
        return { decision: "deny", reason: "invalid_task_id" };
      }
    }
    return { decision: "allow", reason: "bounded_reversible_engineering_action" };
  }

  if (policy === "free_model_only") {
    if (!ACTION_STATES[action]?.has(task.state)) {
      return { decision: "deny", reason: "action_not_valid_for_task_state" };
    }
    if (provider === "mock") {
      return { decision: "allow", reason: "deterministic_mock_has_no_external_cost" };
    }
    if (!provider || !FREE_PROVIDERS.has(provider)) {
      return { decision: "wait_for_owner", reason: "provider_not_in_zero_cost_allowlist" };
    }
    if (freeProviderConfirmed !== true || estimatedCostUsd !== 0) {
      return { decision: "wait_for_owner", reason: "free_provider_and_zero_cost_not_verified" };
    }
    return { decision: "allow", reason: "explicitly_confirmed_zero_cost_provider" };
  }

  if (policy === "exact_code_approval") {
    if (!validApproval(approval, {
      scope: "exact-code-task",
      taskHash: task.proposalHash,
      requestedBy: task.requestedBy,
      taskBaseRef: task.baseRef,
      taskBaseSha: task.baseSha,
      now
    })) return { decision: "wait_for_owner", reason: "exact_code_task_approval_required" };
    if (task.state !== "executing") return { decision: "deny", reason: "task_not_in_executing_state" };
    return { decision: "allow", reason: "exact_owner_approved_code_task" };
  }

  if (policy === "publish_approval") {
    if (task.state !== "ready_for_review") return { decision: "deny", reason: "task_not_ready_for_review" };
    if (!validApproval(approval, {
      scope: "publish-pull-request",
      taskHash: task.proposalHash,
      requestedBy: task.requestedBy,
      taskBaseRef: task.baseRef,
      taskBaseSha: task.baseSha,
      now
    })) return { decision: "wait_for_owner", reason: "separate_pull_request_publication_approval_required" };
    return { decision: "allow", reason: "owner_approved_exact_pull_request_content" };
  }

  return { decision: "deny", reason: "unhandled_policy" };
}

export function nextAutonomyStep(task) {
  if (!isPlainRecord(task) || !TASK_STATES.has(task.state)) return { step: "stop", reason: "invalid_task_state", requiresOwner: true };
  const steps = {
    queued: ["inspect_repository", false],
    inspecting: ["generate_plan", false],
    planning: ["generate_code_proposal", false],
    awaiting_approval: ["wait_for_owner_code_approval", true],
    executing: ["write_isolated_worktree", false],
    testing: ["run_fixed_tests", false],
    repairing: ["generate_repair_proposal", false],
    ready_for_review: ["wait_for_owner_review_and_publish_decision", true],
    blocked: ["wait_for_owner_unblock", true],
    failed: ["stop_terminal_failure", true],
    cancelled: ["stop_cancelled", false]
  };
  const [step, requiresOwner] = steps[task.state];
  return { step, requiresOwner, reason: "derived_from_persisted_task_state" };
}

export function getAutonomyRetryDelayMs({ action, attempt, retryable, baseMs = DEFAULT_LIMITS.retryBaseMs, maxMs = DEFAULT_LIMITS.retryMaxMs } = {}) {
  if (!SAFE_RETRY_ACTIONS.has(action) || retryable !== true) return null;
  if (!Number.isInteger(attempt) || attempt < 1 || attempt >= DEFAULT_LIMITS.maxRetries) return null;
  if (!Number.isSafeInteger(baseMs) || baseMs < 1 || !Number.isSafeInteger(maxMs) || maxMs < baseMs) return null;
  return Math.min(maxMs, baseMs * (2 ** (attempt - 1)));
}

export const AUTONOMY_KERNEL_POLICY = Object.freeze({
  actions: ACTIONS,
  limits: DEFAULT_LIMITS,
  retryableActions: Object.freeze([...SAFE_RETRY_ACTIONS]),
  requiresHumanFor: Object.freeze(["write_isolated_worktree", "commit_and_publish_pull_request"]),
  alwaysForbidden: Object.freeze(["merge_pull_request", "deploy", "send_external_message", "submit_external_form", "spend_money", "modify_secret", "modify_permissions", "delete_file", "install_dependency", "modify_ci_workflow"])
});
