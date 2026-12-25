import { createHash } from "node:crypto";
import { validateCodeTask } from "./write-policy.mjs";
const TASK_ID = /^[a-z0-9][a-z0-9-]{7,63}$/;
const STATES = new Set([
  "queued", "inspecting", "planning", "awaiting_approval", "executing",
  "testing", "repairing", "ready_for_review", "blocked", "failed", "cancelled"
]);
const TERMINAL = new Set(["ready_for_review", "failed", "cancelled"]);
const TRANSITIONS = Object.freeze({
  queued: new Set(["inspecting", "blocked", "cancelled"]),
  inspecting: new Set(["planning", "blocked", "failed", "cancelled"]),
  planning: new Set(["awaiting_approval", "blocked", "failed", "cancelled"]),
  awaiting_approval: new Set(["executing", "planning", "cancelled"]),
  executing: new Set(["testing", "blocked", "failed", "cancelled"]),
  testing: new Set(["testing", "repairing", "ready_for_review", "blocked", "failed", "cancelled"]),
  repairing: new Set(["planning", "testing", "blocked", "failed", "cancelled"]),
  ready_for_review: new Set(),
  blocked: new Set(["inspecting", "planning", "cancelled"]),
  failed: new Set(["inspecting", "cancelled"]),
  cancelled: new Set()
});
const MAX_EVENTS = 200;
const MAX_REPLAY_EVENTS = 1000;
const MAX_MESSAGE = 2000;

function text(value, label, max = MAX_MESSAGE) {
  if (typeof value !== "string" || !value.trim() || value.length > max) {
    throw new Error(label + " is missing or invalid.");
  }
  return value.trim();
}

function timestamp(value, label = "Event timestamp") {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,3})?(?:Z|[+-]\d{2}:\d{2})$/.test(value) || !Number.isFinite(Date.parse(value))) {
    throw new Error(label + " must be a valid date-time string.");
  }
  return value;
}

function clone(value) {
  return JSON.parse(JSON.stringify(value));
}

export function createEngineeringTask({ taskId, objective, requestedBy, repository, baseRef, baseSha = null, createdAt = new Date().toISOString() }) {
  if (typeof taskId !== "string" || !TASK_ID.test(taskId)) throw new Error("A valid E.V.O. task ID is required.");
  createdAt = timestamp(createdAt, "Task creation timestamp");
  const repo = text(repository, "Repository", 200);
  if (!/^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/.test(repo)) throw new Error("Repository must use owner/name form.");
  const ref = text(baseRef, "Base ref", 120);
  if (!/^[A-Za-z0-9._/-]+$/.test(ref) || ref.includes("..") || ref.startsWith("-")) throw new Error("Base ref is unsafe.");
  if (baseSha !== null && (typeof baseSha !== "string" || !/^[a-f0-9]{40}$/i.test(baseSha))) throw new Error("Base commit SHA is invalid.");
  return {
    schemaVersion: 1,
    taskId,
    objective: text(objective, "Objective", 1000),
    requestedBy: text(requestedBy, "Requesting owner", 128),
    repository: repo,
    baseRef: ref,
    baseSha,
    state: "queued",
    revision: 0,
    createdAt,
    updatedAt: createdAt,
    plan: [],
    approvals: [],
    result: null,
    error: null,
    events: [{ revision: 0, from: null, to: "queued", actor: "owner", message: "Task accepted.", at: createdAt }]
  };
}

export function validateEngineeringPlan(plan) {
  if (!Array.isArray(plan) || plan.length < 1 || plan.length > 20) throw new Error("An engineering plan must contain 1–20 steps.");
  const seen = new Set();
  return plan.map((step, index) => {
    if (!step || typeof step !== "object" || Array.isArray(step)) throw new Error("Each plan step must be an object.");
    const id = text(step.id, "Step ID", 40);
    if (!/^[a-z0-9][a-z0-9-]{0,39}$/.test(id) || seen.has(id)) throw new Error("Plan step IDs must be unique lowercase slugs.");
    seen.add(id);
    const kind = step.kind;
    if (!["inspect", "code_generate", "code_repair", "test", "review"].includes(kind)) {
      throw new Error("Unsupported engineering step kind: " + String(kind));
    }
    const description = text(step.description, "Step description", 500);
    const requiresApproval = kind === "code_generate" || kind === "code_repair";
    if (step.requiresApproval !== undefined && step.requiresApproval !== requiresApproval) {
      throw new Error("Code-writing steps must require owner approval; read/test steps cannot claim write approval.");
    }
    return { id, order: index + 1, kind, description, requiresApproval };
  });
}

export function attachEngineeringProposal(task, proposal, { actor, at = new Date().toISOString(), repairAttempt = 0, repairPending = false } = {}) {
  if (!task || task.state !== "planning") throw new Error("A task must be in planning state before attaching a code proposal.");
  at = timestamp(at);
  const validated = validateCodeTask(proposal);
  if (!Number.isInteger(repairAttempt) || repairAttempt < 0 || repairAttempt > 2) throw new Error("Repair attempt must be between zero and two.");
  const proposalHash = createHash("sha256").update(JSON.stringify(validated)).digest("hex");
  const next = clone(task);
  next.proposal = validated;
  next.proposalHash = proposalHash;
  next.result = { ...(next.result && typeof next.result === "object" ? next.result : {}), repairAttempt, repairPending: repairPending === true };
  next.revision += 1;
  next.updatedAt = at;
  next.events.push({ revision: next.revision, from: "planning", to: "planning", actor: text(actor, "Proposal author", 128), message: "Attached exact code proposal " + proposalHash + ".", at });
  if (next.events.length > MAX_EVENTS) next.events = next.events.slice(-MAX_EVENTS);
  return next;
}

export function transitionEngineeringTask(task, { to, actor, message, at = new Date().toISOString(), evidence = null }) {
  if (!task || task.schemaVersion !== 1 || !STATES.has(task.state)) throw new Error("A valid E.V.O. engineering task snapshot is required.");
  if (!STATES.has(to) || !TRANSITIONS[task.state].has(to)) {
    throw new Error("Illegal engineering task transition: " + task.state + " -> " + String(to));
  }
  at = timestamp(at);
  const who = text(actor, "Transition actor", 128);
  const note = text(message, "Transition message");
  if (to === "executing" && who !== task.requestedBy) throw new Error("Only the requesting owner may authorize the execution transition.");
  if (to === "executing" && !task.approvals.some(item => item.scope === "exact-code-task" && item.approvedBy === who && item.taskHash === task.proposalHash && item.baseRef === task.baseRef && item.baseSha === (task.baseSha ?? null) && item.consumed === true && item.expiresAt > Date.now())) {
    throw new Error("A consumed, unexpired exact code-task approval from the requesting owner is required before execution.");
  }
  if (to === "awaiting_approval" && (!Array.isArray(task.plan) || task.plan.length < 1 || !/^[a-f0-9]{64}$/.test(task.proposalHash || ""))) throw new Error("A reviewed plan and exact code proposal are required before approval.");
  const next = clone(task);
  const from = next.state;
  next.state = to;
  next.revision += 1;
  next.updatedAt = at;
  next.error = to === "failed" || to === "blocked" ? note : null;
  if (evidence !== null) next.result = clone(evidence);
  next.events.push({ revision: next.revision, from, to, actor: who, message: note, at });
  if (next.events.length > MAX_EVENTS) next.events = next.events.slice(-MAX_EVENTS);
  return next;
}


/**
 * Deterministically verifies the persisted task event chain against its
 * snapshot. It never mutates the task or repairs/replays state.
 */
export function replayEngineeringTaskEvents(task) {
  const invalid = reason => ({ valid: false, reason });
  try {
    if (!task || typeof task !== "object" || Array.isArray(task) ||
        Object.getPrototypeOf(task) !== Object.prototype ||
        task.schemaVersion !== 1 || !Number.isInteger(task.revision) ||
        !STATES.has(task.state) || !Array.isArray(task.events) ||
        Object.getPrototypeOf(task.events) !== Array.prototype ||
        task.events.length < 1 || task.events.length > MAX_REPLAY_EVENTS) {
      return invalid("invalid_task_snapshot_or_event_window");
    }

    let previousRevision = null;
    let previousState = null;
    for (let index = 0; index < task.events.length; index++) {
      const event = task.events[index];
      if (!event || typeof event !== "object" || Array.isArray(event) ||
          Object.getPrototypeOf(event) !== Object.prototype ||
          !Number.isInteger(event.revision) || event.revision < 0 ||
          typeof event.actor !== "string" || !event.actor.trim() || event.actor.length > 128 ||
          typeof event.message !== "string" || !event.message.trim() || event.message.length > MAX_MESSAGE ||
          typeof event.at !== "string" || !Number.isFinite(Date.parse(event.at)) ||
          !STATES.has(event.to)) {
        return invalid("malformed_event");
      }
      if (index === 0) {
        if (event.revision === 0) {
          if (event.from !== null || event.to !== "queued" || event.actor !== "owner") {
            return invalid("invalid_initial_event");
          }
        } else if (!STATES.has(event.from)) {
          return invalid("truncated_window_missing_prior_state");
        }
      } else {
        if (event.revision !== previousRevision + 1) return invalid("event_revision_gap");
        if (event.from !== previousState) return invalid("event_state_chain_mismatch");
      }

      if (event.from !== null) {
        if (!STATES.has(event.from)) return invalid("invalid_event_source_state");
        if (event.from === event.to) {
          if (!["planning", "awaiting_approval", "testing"].includes(event.from)) {
            return invalid("unsupported_same_state_event");
          }
        } else if (!TRANSITIONS[event.from]?.has(event.to)) {
          return invalid("illegal_event_transition");
        }
      }
      if (event.to === "executing" && event.actor !== task.requestedBy) {
        return invalid("unauthorized_execution_actor");
      }

      previousRevision = event.revision;
      previousState = event.to;
    }

    const firstRevision = task.events[0].revision;
    const last = task.events[task.events.length - 1];
    if (last.revision !== task.revision) return invalid("snapshot_revision_does_not_match_event_tail");
    if (last.to !== task.state) return invalid("snapshot_state_does_not_match_event_tail");

    return {
      valid: true,
      eventsVerified: task.events.length,
      firstRevision,
      lastRevision: last.revision,
      state: last.to,
      truncated: firstRevision > 0,
      eventDigest: createHash("sha256").update(JSON.stringify(task.events)).digest("hex")
    };
  } catch {
    return invalid("malformed_event_data");
  }
}

export function attachEngineeringPlan(task, plan, { actor, at = new Date().toISOString() } = {}) {
  if (!task || task.state !== "planning") throw new Error("A task must be in planning state before attaching a plan.");
  at = timestamp(at);
  const next = clone(task);
  next.plan = validateEngineeringPlan(plan);
  next.revision += 1;
  next.updatedAt = at;
  next.events.push({ revision: next.revision, from: "planning", to: "planning", actor: text(actor, "Plan author", 128), message: "Validated " + next.plan.length + " bounded engineering steps.", at });
  if (next.events.length > MAX_EVENTS) next.events = next.events.slice(-MAX_EVENTS);
  return next;
}

export function recordEngineeringApproval(task, { approvedBy, taskHash, expiresAt, at = new Date().toISOString() }) {
  if (!task || task.state !== "awaiting_approval") throw new Error("The task is not awaiting owner approval.");
  at = timestamp(at);
  const owner = text(approvedBy, "Approving owner", 128);
  if (owner !== task.requestedBy) throw new Error("Only the requesting owner may approve this engineering task.");
  if (typeof taskHash !== "string" || !/^[a-f0-9]{64}$/.test(taskHash) || taskHash !== task.proposalHash) throw new Error("Approval must bind to the exact SHA-256 code proposal attached to this task.");
  if (!Number.isFinite(expiresAt) || expiresAt <= Date.now() || expiresAt > Date.now() + 15 * 60_000) {
    throw new Error("Approval must expire within 15 minutes.");
  }
  const next = clone(task);
  next.approvals.push({ scope: "exact-code-task", approvedBy: owner, taskHash, baseRef: task.baseRef, baseSha: task.baseSha ?? null, expiresAt, at, consumed: false });
  next.revision += 1;
  next.updatedAt = at;
  next.events.push({ revision: next.revision, from: "awaiting_approval", to: "awaiting_approval", actor: owner, message: "Owner approved the exact code proposal; approval is one-time and expiring.", at });
  if (next.events.length > MAX_EVENTS) next.events = next.events.slice(-MAX_EVENTS);
  return next;
}

export function consumeEngineeringApproval(task, { approvedBy, taskHash, now = Date.now() }) {
  if (!task || task.state !== "awaiting_approval") throw new Error("The task must be awaiting approval before an approval can be consumed.");
  if (approvedBy !== task.requestedBy) throw new Error("Only the requesting owner may consume this engineering approval.");
  if (typeof taskHash !== "string" || !/^[a-f0-9]{64}$/.test(taskHash) || taskHash !== task.proposalHash) {
    throw new Error("Approval consumption must match the exact current proposal hash.");
  }
  const next = clone(task);
  const approval = next.approvals.findLast(item =>
    item.scope === "exact-code-task" &&
    item.approvedBy === task.requestedBy &&
    item.taskHash === task.proposalHash &&
    item.baseRef === task.baseRef &&
    item.baseSha === (task.baseSha ?? null) &&
    !item.consumed &&
    Number.isFinite(item.expiresAt) &&
    item.expiresAt > now
  );
  if (!approval) throw new Error("No valid unconsumed approval exists for this exact proposal.");
  approval.consumed = true;
  approval.consumedAt = new Date(now).toISOString();
  return next;
}

export function getEngineeringTaskCapabilities(task) {
  const state = task?.state;
  return Object.freeze({
    canInspect: ["queued", "inspecting", "blocked", "failed"].includes(state),
    canPlan: ["planning", "blocked"].includes(state),
    canRequestApproval: state === "planning" && Array.isArray(task.plan) && task.plan.length > 0 && /^[a-f0-9]{64}$/.test(task.proposalHash || ""),
    canExecuteCode: state === "awaiting_approval" && Array.isArray(task.approvals) && task.approvals.some(a =>
      a.scope === "exact-code-task" &&
      a.approvedBy === task.requestedBy &&
      a.taskHash === task.proposalHash &&
      a.baseRef === task.baseRef &&
      a.baseSha === (task.baseSha ?? null) &&
      !a.consumed &&
      Number.isFinite(a.expiresAt) &&
      a.expiresAt > Date.now()
    ),
    canTest: state === "testing",
    canRepair: state === "testing",
    canDeliverForReview: state === "ready_for_review",
    terminal: TERMINAL.has(state),
    mayCommit: false,
    mayPush: false,
    mayCreatePullRequest: false,
    mayMerge: false,
    mayDeploy: false
  });
}

export const ENGINEERING_ORCHESTRATOR_POLICY = Object.freeze({
  maxPlanSteps: 20,
  maxEvents: MAX_EVENTS,
  maxReplayEvents: MAX_REPLAY_EVENTS,
  approvalTtlMaxMs: 15 * 60_000,
  repairAttemptsMax: 2,
  requiresOwnerApprovalForCodeWrites: true,
  externalOperations: Object.freeze(["commit", "push", "create_pull_request", "merge", "deploy", "secret_write", "permission_change"])
});

/**
 * Explicit owner-only requeue for lifecycle tasks paused in blocked state.
 * The prior pause evidence is retained and marked resolved for audit.
 */
export function requeueBlockedEngineeringTask(task, {
  ownerId,
  reason,
  at = new Date().toISOString()
} = {}) {
  if (!task || task.schemaVersion !== 1 || task.state !== "blocked" ||
      typeof ownerId !== "string" || !ownerId.trim() || task.requestedBy !== ownerId ||
      !task.result?.lifecyclePause || task.result.lifecyclePause.requiresOwner !== true) {
    throw new Error("Only the requesting owner can requeue a lifecycle task blocked for owner review.");
  }
  if (typeof reason !== "string" || reason.trim().length < 5 || reason.length > 500) {
    throw new Error("A concise owner requeue reason between 5 and 500 characters is required.");
  }
  if (typeof at !== "string" || !Number.isFinite(Date.parse(at))) {
    throw new Error("A valid owner requeue timestamp is required.");
  }
  const evidence = {
    ...(task.result && typeof task.result === "object" ? task.result : {}),
    lifecyclePause: {
      ...task.result.lifecyclePause,
      requiresOwner: false,
      resolvedAt: at,
      resolvedBy: ownerId,
      resolutionReason: reason.trim()
    }
  };
  return transitionEngineeringTask(task, {
    to: "planning",
    actor: ownerId,
    message: "The requesting owner explicitly requeued the task after reviewing its lifecycle pause.",
    at,
    evidence
  });
}
