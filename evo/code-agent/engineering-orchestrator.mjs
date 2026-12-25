import { createHash } from "node:crypto";
import { validateCodeTask } from "./write-policy.mjs";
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

export function createEngineeringTask({ taskId, objective, requestedBy, repository, baseRef, baseSha = null, createdAt = new Date().toISOString() }) {
  if (typeof taskId !== "string" || !TASK_ID.test(taskId)) throw new Error("A valid E.V.O. task ID is required.");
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

export function attachEngineeringProposal(task, proposal, { actor, at = new Date().toISOString(), repairAttempt = 0 } = {}) {
  if (!task || task.state !== "planning") throw new Error("A task must be in planning state before attaching a code proposal.");
  const validated = validateCodeTask(proposal);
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

export function transitionEngineeringTask(task, { to, actor, message, at = new Date().toISOString(), evidence = null }) {
  if (!task || task.schemaVersion !== 1 || !STATES.has(task.state)) throw new Error("A valid E.V.O. engineering task snapshot is required.");
  if (!STATES.has(to) || !TRANSITIONS[task.state].has(to)) {
    throw new Error("Illegal engineering task transition: " + task.state + " -> " + String(to));
  }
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

export function recordPullRequestApproval(task, { approvedBy, taskHash, expiresAt, at = new Date().toISOString() }) {
  if (!task || task.state !== "ready_for_review") throw new Error("Only a fully tested task can be approved for pull-request publication.");
  if (task.result?.hostedExecution?.testsPassed !== true) throw new Error("Pull-request publication requires passing hosted test evidence.");
  const owner = text(approvedBy, "Approving owner", 128);
  if (owner !== task.requestedBy) throw new Error("Only the requesting owner may approve pull-request publication.");
  if (typeof taskHash !== "string" || !/^[a-f0-9]{64}$/.test(taskHash) || taskHash !== task.proposalHash) {
    throw new Error("Publication approval must bind to the exact SHA-256 code proposal.");
  }
  if (typeof task.baseSha !== "string" || !/^[a-f0-9]{40}$/i.test(task.baseSha)) throw new Error("Publication approval requires the exact pinned base commit.");
  if (!Number.isFinite(expiresAt) || expiresAt <= Date.now() || expiresAt > Date.now() + 5 * 60_000) {
    throw new Error("Publication approval must expire within five minutes.");
  }
  if (task.result?.pullRequest?.url) throw new Error("A pull request has already been published for this task.");
  const next = clone(task);
  next.approvals.push({
    scope: "publish-pull-request", approvedBy: owner, taskHash,
    baseRef: task.baseRef, baseSha: task.baseSha, expiresAt, at, consumed: false
  });
  next.revision += 1;
  next.updatedAt = at;
  next.events.push({ revision: next.revision, from: "ready_for_review", to: "ready_for_review", actor: owner, message: "Owner approved one-time publication of the tested proposal as a GitHub pull request.", at });
  if (next.events.length > MAX_EVENTS) next.events = next.events.slice(-MAX_EVENTS);
  return next;
}

export function consumePullRequestApproval(task, { approvedBy, taskHash, now = Date.now() }) {
  if (!task || task.state !== "ready_for_review") throw new Error("The task must be ready for review before publication approval can be consumed.");
  if (approvedBy !== task.requestedBy) throw new Error("Only the requesting owner may consume publication approval.");
  if (task.result?.hostedExecution?.testsPassed !== true || task.result?.pullRequest?.url) {
    throw new Error("Publication requires passing tests and no existing pull request.");
  }
  if (typeof taskHash !== "string" || !/^[a-f0-9]{64}$/.test(taskHash) || taskHash !== task.proposalHash) {
    throw new Error("Publication approval consumption must match the exact current proposal hash.");
  }
  const next = clone(task);
  const approval = next.approvals.findLast(item =>
    item.scope === "publish-pull-request" &&
    item.approvedBy === task.requestedBy &&
    item.taskHash === task.proposalHash &&
    item.baseRef === task.baseRef &&
    item.baseSha === task.baseSha &&
    !item.consumed &&
    Number.isFinite(item.expiresAt) &&
    item.expiresAt > now
  );
  if (!approval) throw new Error("No valid unconsumed pull-request publication approval exists.");
  approval.consumed = true;
  approval.consumedAt = new Date(now).toISOString();
  next.revision += 1;
  next.updatedAt = new Date(now).toISOString();
  next.events.push({ revision: next.revision, from: "ready_for_review", to: "ready_for_review", actor: approvedBy, message: "One-time pull-request publication approval consumed for the exact tested proposal and base commit.", at: next.updatedAt });
  if (next.events.length > MAX_EVENTS) next.events = next.events.slice(-MAX_EVENTS);
  return next;
}

export function attachPublishedPullRequest(task, { publication, at = new Date().toISOString() }) {
  if (!task || task.state !== "ready_for_review") throw new Error("Only a tested task ready for review can receive a pull request.");
  if (task.result?.hostedExecution?.testsPassed !== true) throw new Error("Pull-request publication requires passing hosted test evidence.");
  if (!publication || publication.proposalHash !== task.proposalHash ||
      publication.baseRef !== task.baseRef || publication.baseSha !== task.baseSha ||
      typeof publication.number !== "number" || !Number.isInteger(publication.number) || publication.number < 1 ||
      typeof publication.url !== "string" || !/^https:\/\/github\.com\/Astrion-AGI\/astrion-core\/pull\/[1-9][0-9]*$/.test(publication.url) ||
      typeof publication.branch !== "string" || !/^evo\/task-[a-z0-9-]{8,64}$/.test(publication.branch) ||
      typeof publication.commitSha !== "string" || !/^[a-f0-9]{40}$/i.test(publication.commitSha)) {
    throw new Error("Published pull-request evidence is invalid or does not match the approved task.");
  }
  if (task.result?.pullRequest?.url) {
    if (task.result.pullRequest.url === publication.url && task.result.pullRequest.proposalHash === task.proposalHash) return clone(task);
    throw new Error("A different pull request is already recorded for this task.");
  }
  const next = clone(task);
  next.result = { ...(next.result || {}), pullRequest: { ...publication, publishedAt: at } };
  next.revision += 1;
  next.updatedAt = at;
  next.events.push({ revision: next.revision, from: "ready_for_review", to: "ready_for_review", actor: "evo-hosted-worker", message: "Published the owner-approved tested proposal as a pull request; merge remains a separate owner action.", at });
  if (next.events.length > MAX_EVENTS) next.events = next.events.slice(-MAX_EVENTS);
  return next;
}

export function getEngineeringTaskCapabilities(task) {
  const state = task?.state;
  const canRequestPullRequestPublication = state === "ready_for_review" &&
    task.result?.hostedExecution?.testsPassed === true &&
    !task.result?.pullRequest?.url &&
    /^[a-f0-9]{64}$/.test(task.proposalHash || "") &&
    typeof task.baseSha === "string" && /^[a-f0-9]{40}$/i.test(task.baseSha);
  const canPublishPullRequest = canRequestPullRequestPublication &&
    Array.isArray(task.approvals) && task.approvals.some(a =>
      a.scope === "publish-pull-request" &&
      a.approvedBy === task.requestedBy &&
      a.taskHash === task.proposalHash &&
      a.baseRef === task.baseRef &&
      a.baseSha === task.baseSha &&
      !a.consumed &&
      Number.isFinite(a.expiresAt) &&
      a.expiresAt > Date.now()
    );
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
    canRepair: state === "repairing",
    canDeliverForReview: state === "ready_for_review",
    canRequestPullRequestPublication,
    canPublishPullRequest,
    terminal: TERMINAL.has(state),
    mayCommit: canPublishPullRequest,
    mayPush: canPublishPullRequest,
    mayCreatePullRequest: canPublishPullRequest,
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
