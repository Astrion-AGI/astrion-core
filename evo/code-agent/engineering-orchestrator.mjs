import { createHash } from "node:crypto";
import { validateCodeTask } from "./write-policy.mjs";
import { createEvolutionaryResearchRun, recordResearchEvidence, assertEvolutionaryResearchIntegrity, summarizeEvolutionaryResearchRun } from "./evolutionary-research-engine.mjs";
const TASK_ID = /^[a-z0-9][a-z0-9-]{7,63}$/;
const STATES = new Set([
  "queued", "inspecting", "planning", "awaiting_approval", "executing",
  "testing", "repairing", "ready_for_review", "blocked", "failed", "cancelled"
]);
const TERMINAL = new Set(["ready_for_review", "failed", "cancelled"]);
const TRANSITIONS = Object.freeze({
  queued: new Set(["inspecting", "cancelled"]),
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
const MAX_MESSAGE = 2000;

function text(value, label, max = MAX_MESSAGE) {
  if (typeof value !== "string" || !value.trim() || value.length > max) {
    throw new Error(label + " is missing or invalid.");
  }
  return value.trim();
}

function clone(value) {
  return JSON.parse(JSON.stringify(value));
}

export function createEngineeringTask({ taskId, objective, requestedBy, repository, baseRef, createdAt = new Date().toISOString() }) {
  if (typeof taskId !== "string" || !TASK_ID.test(taskId)) throw new Error("A valid E.V.O. task ID is required.");
  const repo = text(repository, "Repository", 200);
  if (!/^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/.test(repo)) throw new Error("Repository must use owner/name form.");
  const ref = text(baseRef, "Base ref", 120);
  if (!/^[A-Za-z0-9._/-]+$/.test(ref) || ref.includes("..") || ref.startsWith("-")) throw new Error("Base ref is unsafe.");
  const cleanObjective = text(objective, "Objective", 1000);
  const cleanOwner = text(requestedBy, "Requesting owner", 128);
  let evolutionaryResearchRun = createEvolutionaryResearchRun({
    runId: "eirp-" + createHash("sha256").update(taskId).digest("hex").slice(0, 20),
    missionId: taskId,
    objective: cleanObjective,
    ownerId: cleanOwner,
    createdAt
  });
  evolutionaryResearchRun = recordResearchEvidence(evolutionaryResearchRun, {
    id: "owner-request",
    kind: "user_input",
    sourceRef: "owner-request:" + taskId,
    summary: cleanObjective,
    sha256: createHash("sha256").update(cleanObjective).digest("hex"),
    observedAt: createdAt
  }, { actor: cleanOwner, at: createdAt });
  return {
    schemaVersion: 1,
    taskId,
    objective: cleanObjective,
    requestedBy: cleanOwner,
    repository: repo,
    baseRef: ref,
    state: "queued",
    revision: 0,
    createdAt,
    updatedAt: createdAt,
    plan: [],
    approvals: [],
    result: null,
    error: null,
    evolutionaryResearchRun,
    events: [{ revision: 0, from: null, to: "queued", actor: "owner", message: "Task accepted with an initialized EIRP research run.", at: createdAt }]
  };
}

export function summarizeEngineeringTaskResearch(task) {
  if (!task || task.schemaVersion !== 1 || typeof task.taskId !== "string") {
    throw new Error("A valid E.V.O. engineering task is required to summarize research.");
  }
  const run = task.evolutionaryResearchRun;
  if (!run) return null;
  if (run.missionId !== task.taskId || run.ownerId !== task.requestedBy) {
    throw new Error("EIRP research summary must remain bound to the exact engineering mission and requesting owner.");
  }
  return summarizeEvolutionaryResearchRun(run);
}

export function attachEngineeringResearchRun(task, researchRun, { actor, at = new Date().toISOString() } = {}) {
  if (!task || task.schemaVersion !== 1 || typeof task.taskId !== "string") {
    throw new Error("A valid E.V.O. engineering task is required to attach research.");
  }
  assertEvolutionaryResearchIntegrity(researchRun);
  if (researchRun.missionId !== task.taskId || researchRun.ownerId !== task.requestedBy) {
    throw new Error("EIRP research must remain bound to the exact engineering mission and requesting owner.");
  }
  const previous = task.evolutionaryResearchRun;
  if (previous) {
    assertEvolutionaryResearchIntegrity(previous);
    if (researchRun.runId !== previous.runId || researchRun.revision <= previous.revision) {
      throw new Error("EIRP research updates must advance the same persistent run.");
    }
    if (previous.events.some((event, index) => researchRun.events[index]?.hash !== event.hash)) {
      throw new Error("EIRP research history cannot be rewritten or forked.");
    }
  }
  if (typeof at !== "string" || !Number.isFinite(Date.parse(at))) throw new Error("Research attachment time must be a valid ISO timestamp.");
  const next = clone(task);
  next.evolutionaryResearchRun = clone(researchRun);
  next.revision += 1;
  next.updatedAt = at;
  next.events.push({
    revision: next.revision,
    from: next.state,
    to: next.state,
    actor: text(actor, "Research updater", 128),
    message: "Attached EIRP research revision " + researchRun.revision + " at stage " + researchRun.stage + ".",
    at
  });
  if (next.events.length > MAX_EVENTS) next.events = next.events.slice(-MAX_EVENTS);
  return next;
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

export function attachEngineeringProposal(task, proposal, {
  actor, at = new Date().toISOString(), repairAttempt = 0,
  sourceSnapshotHash = null, baseSha = null, reviewEvidenceHash = null, reviewRecordId = null, reviewedArtifactHash = null
} = {}) {
  if (!task || task.state !== "planning") throw new Error("A task must be in planning state before attaching a code proposal.");
  const validated = validateCodeTask(proposal);
  if (!Number.isInteger(repairAttempt) || repairAttempt < 0 || repairAttempt > 2) throw new Error("Repair attempt must be between zero and two.");
  const hasReviewBinding = sourceSnapshotHash !== null || baseSha !== null || reviewEvidenceHash !== null || reviewRecordId !== null || reviewedArtifactHash !== null;
  if (hasReviewBinding && (!/^[a-f0-9]{64}$/.test(sourceSnapshotHash || "") ||
      !/^[a-f0-9]{40}$/.test(baseSha || "") || !/^[a-f0-9]{64}$/.test(reviewEvidenceHash || "") || !/^[a-f0-9]{32}$/.test(reviewRecordId || "") || !/^[a-f0-9]{64}$/.test(reviewedArtifactHash || ""))) {
    throw new Error("A reviewed proposal must include its exact source snapshot, base commit, review record and combined artifact hashes.");
  }
  const proposalHash = createHash("sha256").update(JSON.stringify(validated)).digest("hex");
  const next = clone(task);
  next.proposal = validated;
  next.proposalHash = proposalHash;
  if (hasReviewBinding) {
    next.sourceSnapshotHash = sourceSnapshotHash;
    next.proposalBaseSha = baseSha;
    next.reviewEvidenceHash = reviewEvidenceHash;
    next.reviewRecordId = reviewRecordId;
    next.reviewedArtifactHash = reviewedArtifactHash;
  }
  if (hasReviewBinding) assertReviewedArtifactBinding(next);
  next.result = { ...(next.result && typeof next.result === "object" ? next.result : {}), repairAttempt };
  next.revision += 1;
  next.updatedAt = at;
  next.events.push({
    revision: next.revision, from: "planning", to: "planning",
    actor: text(actor, "Proposal author", 128),
    message: "Attached exact code proposal " + proposalHash + (hasReviewBinding ? " against reviewed base " + baseSha + " (snapshot " + sourceSnapshotHash + ", review " + reviewedArtifactHash + ")." : "."),
    at
  });
  if (next.events.length > MAX_EVENTS) next.events = next.events.slice(-MAX_EVENTS);
  return next;
}

export function transitionEngineeringTask(task, { to, actor, message, at = new Date().toISOString(), evidence = null }) {
  if (!task || task.schemaVersion !== 1 || !STATES.has(task.state)) throw new Error("A valid E.V.O. engineering task snapshot is required.");
  assertReviewedArtifactBinding(task);
  if (!STATES.has(to) || !TRANSITIONS[task.state].has(to)) {
    throw new Error("Illegal engineering task transition: " + task.state + " -> " + String(to));
  }
  const who = text(actor, "Transition actor", 128);
  const note = text(message, "Transition message");
  if (to === "executing" && who !== task.requestedBy) throw new Error("Only the requesting owner may authorize the execution transition.");
  if (to === "executing" && !task.approvals.some(item =>
      item.scope === "exact-code-task" && item.approvedBy === who &&
      item.taskHash === task.proposalHash && item.consumed === true &&
      item.expiresAt > Date.now() && (!task.proposalBaseSha || item.baseSha === task.proposalBaseSha) &&
      (!task.reviewedArtifactHash || item.reviewedArtifactHash === task.reviewedArtifactHash))) {
    throw new Error("A consumed, unexpired owner approval bound to the exact code proposal and reviewed base is required before execution.");
  }
  if (to === "awaiting_approval" && (!Array.isArray(task.plan) || task.plan.length < 1 || !/^[a-f0-9]{64}$/.test(task.proposalHash || ""))) throw new Error("A reviewed plan and exact code proposal are required before approval.");
  if (to === "awaiting_approval" && (task.sourceSnapshotHash || task.proposalBaseSha || task.reviewEvidenceHash || task.reviewRecordId || task.reviewedArtifactHash) &&
      (!/^[a-f0-9]{64}$/.test(task.sourceSnapshotHash || "") ||
       !/^[a-f0-9]{40}$/.test(task.proposalBaseSha || "") ||
       !/^[a-f0-9]{64}$/.test(task.reviewEvidenceHash || "") ||
       !/^[a-f0-9]{32}$/.test(task.reviewRecordId || "") ||
       !/^[a-f0-9]{64}$/.test(task.reviewedArtifactHash || ""))) {
    throw new Error("The reviewed proposal source binding is incomplete or invalid.");
  }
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

export function assertReviewedArtifactBinding(task) {
  if (!task?.reviewedArtifactHash) return true;
  const plan = validateEngineeringPlan(task.plan);
  const proposal = validateCodeTask(task.proposal);
  const proposalHash = createHash("sha256").update(JSON.stringify(proposal)).digest("hex");
  if (proposalHash !== task.proposalHash) throw new Error("Stored code proposal no longer matches its approved proposal hash.");
  const planHash = createHash("sha256").update(JSON.stringify(plan)).digest("hex");
  const expected = createHash("sha256").update(JSON.stringify({
    repository: task.repository,
    baseRef: task.baseRef,
    baseSha: task.proposalBaseSha,
    sourceSnapshotHash: task.sourceSnapshotHash,
    evidenceHash: task.reviewEvidenceHash,
    planHash,
    proposalHash
  })).digest("hex");
  if (expected !== task.reviewedArtifactHash) throw new Error("Stored plan, source snapshot and code proposal no longer match the reviewed artifact hash.");
  return true;
}

export function attachEngineeringPlan(task, plan, { actor, at = new Date().toISOString() } = {}) {
  if (!task || task.state !== "planning") throw new Error("A task must be in planning state before attaching a plan.");
  const next = clone(task);
  next.plan = validateEngineeringPlan(plan);
  next.revision += 1;
  next.updatedAt = at;
  next.events.push({ revision: next.revision, from: "planning", to: "planning", actor: text(actor, "Plan author", 128), message: "Validated " + next.plan.length + " bounded engineering steps.", at });
  if (next.events.length > MAX_EVENTS) next.events = next.events.slice(-MAX_EVENTS);
  return next;
}

export function recordEngineeringApproval(task, { approvedBy, taskHash, baseSha, reviewedArtifactHash, expiresAt, at = new Date().toISOString() }) {
  if (!task || task.state !== "awaiting_approval") throw new Error("The task is not awaiting owner approval.");
  assertReviewedArtifactBinding(task);
  const owner = text(approvedBy, "Approving owner", 128);
  if (owner !== task.requestedBy) throw new Error("Only the requesting owner may approve this engineering task.");
  if (typeof taskHash !== "string" || !/^[a-f0-9]{64}$/.test(taskHash) || taskHash !== task.proposalHash) throw new Error("Approval must bind to the exact SHA-256 code proposal attached to this task.");
  if (task.proposalBaseSha && baseSha !== task.proposalBaseSha) throw new Error("Approval must also bind to the exact reviewed base commit.");
  if (task.reviewedArtifactHash && reviewedArtifactHash !== task.reviewedArtifactHash) throw new Error("Approval must also bind to the exact reviewed plan, source and code artifact.");
  if (baseSha && (!/^[a-f0-9]{40}$/.test(baseSha) || baseSha !== task.proposalBaseSha)) throw new Error("Approval base commit does not match the reviewed source snapshot.");
  if (!Number.isFinite(expiresAt) || expiresAt <= Date.now() || expiresAt > Date.now() + 15 * 60_000) {
    throw new Error("Approval must expire within 15 minutes.");
  }
  const next = clone(task);
  next.approvals.push({ scope: "exact-code-task", approvedBy: owner, taskHash, ...(task.proposalBaseSha ? { baseSha: task.proposalBaseSha } : {}), ...(task.reviewedArtifactHash ? { reviewedArtifactHash: task.reviewedArtifactHash } : {}), expiresAt, at, consumed: false });
  next.revision += 1;
  next.updatedAt = at;
  next.events.push({ revision: next.revision, from: "awaiting_approval", to: "awaiting_approval", actor: owner, message: "Owner approved the exact code proposal; approval is one-time and expiring.", at });
  if (next.events.length > MAX_EVENTS) next.events = next.events.slice(-MAX_EVENTS);
  return next;
}

export function consumeEngineeringApproval(task, { approvedBy, taskHash, now = Date.now() }) {
  if (!task || task.state !== "awaiting_approval") throw new Error("The task must be awaiting approval before an approval can be consumed.");
  assertReviewedArtifactBinding(task);
  if (approvedBy !== task.requestedBy) throw new Error("Only the requesting owner may consume this engineering approval.");
  if (typeof taskHash !== "string" || !/^[a-f0-9]{64}$/.test(taskHash) || taskHash !== task.proposalHash) {
    throw new Error("Approval consumption must match the exact current proposal hash.");
  }
  const next = clone(task);
  const approval = next.approvals.findLast(item =>
    item.scope === "exact-code-task" &&
    item.approvedBy === task.requestedBy &&
    item.taskHash === task.proposalHash &&
    (!task.proposalBaseSha || item.baseSha === task.proposalBaseSha) &&
    (!task.reviewedArtifactHash || item.reviewedArtifactHash === task.reviewedArtifactHash) &&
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
  assertReviewedArtifactBinding(task);
  return Object.freeze({
    canInspect: ["queued", "inspecting", "blocked", "failed"].includes(state),
    canPlan: ["planning", "blocked"].includes(state),
    canRequestApproval: state === "planning" && Array.isArray(task.plan) && task.plan.length > 0 && /^[a-f0-9]{64}$/.test(task.proposalHash || ""),
    canExecuteCode: state === "awaiting_approval" && Array.isArray(task.approvals) && task.approvals.some(a =>
      a.scope === "exact-code-task" &&
      a.approvedBy === task.requestedBy &&
      a.taskHash === task.proposalHash &&
      (!task.proposalBaseSha || a.baseSha === task.proposalBaseSha) &&
      (!task.reviewedArtifactHash || a.reviewedArtifactHash === task.reviewedArtifactHash) &&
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
  approvalTtlMaxMs: 15 * 60_000,
  repairAttemptsMax: 2,
  requiresOwnerApprovalForCodeWrites: true,
  externalOperations: Object.freeze(["commit", "push", "create_pull_request", "merge", "deploy", "secret_write", "permission_change"])
});

export function replayEngineeringTaskEvents(task) {
  const invalid = reason => ({ valid: false, reason });
  try {
    if (!task || typeof task !== "object" || Array.isArray(task) ||
        Object.getPrototypeOf(task) !== Object.prototype ||
        task.schemaVersion !== 1 || !Number.isInteger(task.revision) ||
        !STATES.has(task.state) || !Array.isArray(task.events) ||
        Object.getPrototypeOf(task.events) !== Array.prototype ||
        task.events.length < 1 || task.events.length > MAX_EVENTS) {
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
  approvalTtlMaxMs: 15 * 60_000,
  repairAttemptsMax: 2,
  requiresOwnerApprovalForCodeWrites: true,
  externalOperations: Object.freeze(["commit", "push", "create_pull_request", "merge", "deploy", "secret_write", "permission_change"])
});
