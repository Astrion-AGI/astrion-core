import { createHash } from "node:crypto";
import { validateCodeTask } from "./write-policy.mjs";
import { evaluateSentry } from "../reliability/sentry.mjs";
import { SentryEvidenceRegistry } from "../reliability/evidence-registry.mjs";
import { SentryFailureMemory } from "../reliability/failure-memory.mjs";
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
  return {
    schemaVersion: 1,
    taskId,
    objective: text(objective, "Objective", 1000),
    requestedBy: text(requestedBy, "Requesting owner", 128),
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
    sentryEvidence: [],
    sentryFailureEvents: [],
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

export function attachEngineeringProposal(task, proposal, { actor, at = new Date().toISOString(), repairAttempt = 0, proposedStrategy } = {}) {
  if (!task || task.state !== "planning") throw new Error("A task must be in planning state before attaching a code proposal.");
  const validated = validateCodeTask(proposal);
  if ((task.sentryFailureEvents || []).length > 0 && proposedStrategy === undefined) throw new Error("A proposed strategy is required when this task has verified SENTRY failure history.");
  if (proposedStrategy !== undefined) {
    const memory = SentryFailureMemory.restore({ events: task.sentryFailureEvents || [], trustedEvidence: task.sentryEvidence || [], verifiedByHost: true });
    const evaluation = evaluateSentry({ proposedStrategy, failureMemory: memory });
    if (evaluation.decision !== "accept") throw new Error("E.V.O. SENTRY " + evaluation.decision + ": " + evaluation.findings.map(item => item.code).join(", "));
  }
  if (!Number.isInteger(repairAttempt) || repairAttempt < 0 || repairAttempt > 2) throw new Error("Repair attempt must be between zero and two.");
  const proposalHash = createHash("sha256").update(JSON.stringify(validated)).digest("hex");
  const next = clone(task);
  next.proposal = validated;
  next.proposalHash = proposalHash;
  next.result = { ...(next.result && typeof next.result === "object" ? next.result : {}), repairAttempt };
  next.revision += 1;
  next.updatedAt = at;
  next.events.push({ revision: next.revision, from: "planning", to: "planning", actor: text(actor, "Proposal author", 128), message: "Attached exact code proposal " + proposalHash + ".", at });
  if (next.events.length > MAX_EVENTS) next.events = next.events.slice(-MAX_EVENTS);
  return next;
}


function mergeTrustedEvidence(taskEvidence = [], evidenceRegistry) {
  if (!(evidenceRegistry instanceof SentryEvidenceRegistry)) throw new Error("A host-controlled SENTRY evidence registry is required.");
  const combined = new Map();
  for (const item of [...taskEvidence, ...evidenceRegistry.auditSnapshot()]) {
    const normalized = {
      ...item,
      observer: typeof item.observer === "string" && item.observer.trim() ? item.observer : "evo-engineering-task-history"
    };
    const prior = combined.get(normalized.ref);
    if (prior && (prior.kind !== normalized.kind || prior.outcome !== normalized.outcome)) {
      throw new Error("Conflicting SENTRY evidence history reference: " + normalized.ref);
    }
    combined.set(normalized.ref, normalized);
  }
  return [...combined.values()];
}

export function recordEngineeringEvidence(task, { evidenceRegistry, actor, strategy, correction, correctionEvidenceRefs = [], at = new Date().toISOString() } = {}) {
  if (!task || task.schemaVersion !== 1 || TERMINAL.has(task.state)) throw new Error("A live engineering task is required to record evidence.");
  const trustedEvidence = mergeTrustedEvidence(task.sentryEvidence || [], evidenceRegistry);
  let failureEvents = task.sentryFailureEvents || [];
  if (strategy !== undefined) {
    const memory = SentryFailureMemory.restore({ events: failureEvents, trustedEvidence, verifiedByHost: true });
    for (const prior of memory.findRepeatedStrategy(strategy)) {
      if (prior.correctionCount >= prior.occurrenceCount) continue;
      memory.recordVerifiedCorrection({
        strategy: prior.strategy,
        failureCode: prior.failureCode,
        correction: correction || "A later host-executed engineering test passed for this strategy.",
        evidenceRefs: correctionEvidenceRefs,
        trustedEvidence,
        verifiedByHost: true
      });
    }
    failureEvents = memory.snapshot();
  }
  const next = clone(task);
  next.sentryEvidence = trustedEvidence;
  next.sentryFailureEvents = failureEvents;
  next.revision += 1;
  next.updatedAt = at;
  next.events.push({
    revision: next.revision, from: task.state, to: task.state,
    actor: text(actor, "Evidence recorder", 128),
    message: "Attached " + trustedEvidence.length + " host-verified SENTRY evidence records.", at
  });
  if (next.events.length > MAX_EVENTS) next.events = next.events.slice(-MAX_EVENTS);
  return next;
}

/** Record a failed engineering strategy only from host-observed failed execution evidence. */
export function recordEngineeringFailure(task, { strategy, failureCode, summary, evidenceRefs, evidenceRegistry, actor, at = new Date().toISOString() } = {}) {
  if (!task || task.schemaVersion !== 1 || TERMINAL.has(task.state)) throw new Error("A live engineering task is required to record a failure.");
  if (!(evidenceRegistry instanceof SentryEvidenceRegistry)) throw new Error("A host-controlled SENTRY evidence registry is required.");
  const trustedEvidence = mergeTrustedEvidence(task.sentryEvidence || [], evidenceRegistry);
  const memory = SentryFailureMemory.restore({
    events: task.sentryFailureEvents || [], trustedEvidence, verifiedByHost: true
  });
  memory.recordVerifiedFailure({ strategy, failureCode, summary, evidenceRefs, trustedEvidence, verifiedByHost: true });
  const next = clone(task);
  next.sentryEvidence = trustedEvidence;
  next.sentryFailureEvents = memory.snapshot();
  next.revision += 1;
  next.updatedAt = at;
  next.events.push({ revision: next.revision, from: task.state, to: task.state, actor: text(actor, "Failure recorder", 128), message: "Recorded host-verified SENTRY failure pattern " + failureCode + ".", at });
  if (next.events.length > MAX_EVENTS) next.events = next.events.slice(-MAX_EVENTS);
  return next;
}


export function failEngineeringTask(task, { strategy, failureCode, summary, evidenceRefs, evidenceRegistry, actor, message, at = new Date().toISOString() } = {}) {
  const recorded = recordEngineeringFailure(task, { strategy, failureCode, summary, evidenceRefs, evidenceRegistry, actor, at });
  return transitionEngineeringTask(recorded, { to: "failed", actor, message: message || summary, at });
}

export function transitionEngineeringTask(task, { to, actor, message, at = new Date().toISOString(), evidence = null, evidenceRegistry = null }) {
  if (!task || task.schemaVersion !== 1 || !STATES.has(task.state)) throw new Error("A valid E.V.O. engineering task snapshot is required.");
  if (!STATES.has(to) || !TRANSITIONS[task.state].has(to)) {
    throw new Error("Illegal engineering task transition: " + task.state + " -> " + String(to));
  }
  const who = text(actor, "Transition actor", 128);
  const note = text(message, "Transition message");
  if (to === "executing" && who !== task.requestedBy) throw new Error("Only the requesting owner may authorize the execution transition.");
  if (to === "executing" && !task.approvals.some(item => item.scope === "exact-code-task" && item.approvedBy === who && item.taskHash === task.proposalHash && item.consumed === true && item.expiresAt > Date.now())) {
    throw new Error("A consumed, unexpired exact code-task approval from the requesting owner is required before execution.");
  }
  if (to === "awaiting_approval" && (!Array.isArray(task.plan) || task.plan.length < 1 || !/^[a-f0-9]{64}$/.test(task.proposalHash || ""))) throw new Error("A reviewed plan and exact code proposal are required before approval.");
  let sentryEvaluation = null;
  if (to === "ready_for_review") {
    if (!(evidenceRegistry instanceof SentryEvidenceRegistry)) {
      throw new Error("E.V.O. SENTRY reject: FALSE_COMPLETION (host evidence registry required).");
    }
    const refs = evidence && typeof evidence === "object" ? evidence : {};
    sentryEvaluation = evaluateSentry({
      completionClaim: {
        claimed: true,
        artifactRef: refs.artifactRef,
        checkRefs: refs.checkRefs
      },
      trustedEvidence: evidenceRegistry.snapshot()
    });
    if (sentryEvaluation.decision !== "accept") {
      throw new Error("E.V.O. SENTRY " + sentryEvaluation.decision + ": " + sentryEvaluation.findings.map(item => item.code).join(", "));
    }
  }
  const next = clone(task);
  const from = next.state;
  next.state = to;
  next.revision += 1;
  next.updatedAt = at;
  next.error = to === "failed" || to === "blocked" ? note : null;
  if (evidence !== null) next.result = clone(evidence);
  if (sentryEvaluation) next.result = { ...next.result, sentryEvaluation };
  next.events.push({ revision: next.revision, from, to, actor: who, message: note, at });
  if (next.events.length > MAX_EVENTS) next.events = next.events.slice(-MAX_EVENTS);
  return next;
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
  next.approvals.push({ scope: "exact-code-task", approvedBy: owner, taskHash, expiresAt, at, consumed: false });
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

/** Enforce the engineering-task approval again at the actual workspace-write boundary. */
export function assertEngineeringWorkspaceApply(task, { requestedBy, taskHash, now = Date.now() } = {}) {
  if (!task || task.schemaVersion !== 1 || task.state !== "executing") {
    throw new Error("Engineering workspace writes require a task in the owner-approved executing state.");
  }
  if (typeof requestedBy !== "string" || requestedBy !== task.requestedBy) {
    throw new Error("Only the requesting owner may apply this engineering task.");
  }
  if (typeof taskHash !== "string" || !/^[a-f0-9]{64}$/.test(taskHash) || taskHash !== task.proposalHash) {
    throw new Error("Workspace write does not match the exact owner-approved engineering proposal.");
  }
  const approval = (task.approvals || []).find(item =>
    item.scope === "exact-code-task" &&
    item.approvedBy === requestedBy &&
    item.taskHash === task.proposalHash &&
    item.consumed === true &&
    Number.isFinite(item.expiresAt) &&
    item.expiresAt > now
  );
  if (!approval) throw new Error("A consumed, unexpired exact proposal approval is required at the workspace-write boundary.");
  return true;
}

export const ENGINEERING_ORCHESTRATOR_POLICY = Object.freeze({
  maxPlanSteps: 20,
  maxEvents: MAX_EVENTS,
  approvalTtlMaxMs: 15 * 60_000,
  repairAttemptsMax: 2,
  requiresOwnerApprovalForCodeWrites: true,
  externalOperations: Object.freeze(["commit", "push", "create_pull_request", "merge", "deploy", "secret_write", "permission_change"])
});
