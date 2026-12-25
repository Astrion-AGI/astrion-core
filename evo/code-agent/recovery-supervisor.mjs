import { replayEngineeringTaskEvents } from "./engineering-orchestrator.mjs";
import { validatePersistedHostedCheckpoint } from "./hosted-engineering-executor.mjs";

const ACTIVE_STATES = new Set(["executing", "testing"]);
const LIFECYCLE_STATES = new Set(["queued", "inspecting", "planning", "repairing"]);
const DEFAULT_MAX_LIFECYCLE_CLAIMS = 20;
const TERMINAL_STATES = new Set(["ready_for_review", "failed", "cancelled"]);
const MAX_LEASE_EVENTS = 100;
const DEFAULT_MAX_CLAIMS = 3;

function record(value) {
  try {
    return value !== null && typeof value === "object" && !Array.isArray(value) &&
      (Object.getPrototypeOf(value) === Object.prototype || Object.getPrototypeOf(value) === null);
  } catch {
    return false;
  }
}

function validDate(value) {
  if (typeof value === "number") return Number.isFinite(value);
  return typeof value === "string" && Number.isFinite(Date.parse(value));
}

function timeMs(value) {
  return typeof value === "number" ? value : Date.parse(value);
}

function ownerDecision(reason, message, nextStep, extra = {}) {
  return {
    decision: "owner_review",
    reason,
    ownerMessage: message,
    nextStep,
    automaticWriteReplay: false,
    ...extra
  };
}

function summarizeLeaseHistory(events) {
  const claims = events.filter(event => event.event_type === "claimed");
  const lifecycleClaims = events.filter(event => event.event_type === "lifecycle_claimed");
  const latest = claims.at(-1);
  const latestLifecycle = lifecycleClaims.at(-1);
  return {
    claimCount: claims.length,
    lifecycleClaimCount: lifecycleClaims.length,
    latestClaimAt: latest?.created_at || latest?.at || null,
    latestLifecycleClaimAt: latestLifecycle?.created_at || latestLifecycle?.at || null,
    eventCount: events.length,
    lastEventType: events.at(-1)?.event_type || null
  };
}

/**
 * Produces a deterministic recovery recommendation without changing task state.
 * Persisted test evidence is checked directly by the hosted executor's trusted
 * integrity verifier; caller-supplied checkpoint booleans are never accepted.
 */
export function assessEngineeringRecovery({
  task,
  lease = null,
  leaseEvents = [],
  leaseHistoryComplete = false,
  taskEventHistoryComplete = true,
  now = Date.now(),
  maxClaims = DEFAULT_MAX_CLAIMS,
  maxLifecycleClaims = DEFAULT_MAX_LIFECYCLE_CLAIMS
} = {}) {
  const invalid = reason => ({
    decision: "stop",
    reason,
    ownerMessage: "E.V.O. could not verify the recovery record. No work was resumed.",
    nextStep: "Inspect the persisted task and lease history before taking action.",
    automaticWriteReplay: false
  });

  if (!record(task) || !Number.isSafeInteger(now) ||
      !Number.isInteger(maxClaims) || maxClaims < 1 || maxClaims > 10 ||
      !Number.isInteger(maxLifecycleClaims) || maxLifecycleClaims < 1 || maxLifecycleClaims > 50 ||
      typeof leaseHistoryComplete !== "boolean" ||
      typeof taskEventHistoryComplete !== "boolean" ||
      !Array.isArray(leaseEvents) || leaseEvents.length > MAX_LEASE_EVENTS ||
      leaseEvents.some(event => !record(event) || typeof event.event_type !== "string")) {
    return invalid("invalid_recovery_input");
  }

  if (taskEventHistoryComplete !== true) return invalid("task_event_history_incomplete");
  const replay = replayEngineeringTaskEvents(task);
  if (!replay.valid) return invalid("task_event_history_invalid:" + replay.reason);
  if (replay.truncated === true) return invalid("task_event_history_truncated");

  const history = summarizeLeaseHistory(leaseEvents);
  const activeLease = record(lease) &&
    typeof lease.owner === "string" && lease.owner.length > 0 &&
    validDate(lease.expiresAt) && timeMs(lease.expiresAt) > now;

  if (task.state === "ready_for_review") {
    const checkpoint = validatePersistedHostedCheckpoint(task);
    if (checkpoint.valid !== true) {
      return ownerDecision(
        "ready_checkpoint_not_trusted",
        "The task is marked ready for review, but its persisted test checkpoint failed independent integrity validation. E.V.O. will not present the result as verified.",
        "Inspect the stored proposal, approval and test evidence before accepting this result.",
        { checkpointReason: String(checkpoint.reason || "checkpoint_not_trusted").slice(0, 160), attemptHistory: history }
      );
    }
  }

  if (TERMINAL_STATES.has(task.state)) {
    return {
      decision: "no_action",
      reason: "task_terminal",
      ownerMessage: "This task is already in a terminal state: " + task.state + ".",
      nextStep: "No recovery action is required.",
      automaticWriteReplay: false,
      attemptHistory: history
    };
  }

  if (task.state === "awaiting_approval") {
    return {
      decision: "wait_for_owner",
      reason: "owner_approval_required",
      ownerMessage: "The exact proposal is waiting for your approval. E.V.O. will not bypass this gate.",
      nextStep: "Review the proposal, base commit and approval scope.",
      automaticWriteReplay: false,
      attemptHistory: history
    };
  }

  if (task.state === "blocked") {
    return ownerDecision(
      "task_blocked",
      "The task was deliberately blocked. Automatic recovery is disabled until the reason is reviewed.",
      "Review the recorded block reason and explicitly unblock or cancel the task.",
      { attemptHistory: history }
    );
  }

  if (LIFECYCLE_STATES.has(task.state)) {
    if (activeLease) {
      return {
        decision: "wait", reason: "lease_still_active",
        ownerMessage: "Another worker still holds an unexpired lifecycle lease.",
        nextStep: "Wait for the current lease to expire or for its owner to release it.",
        automaticWriteReplay: false, attemptHistory: history
      };
    }
    if (leaseHistoryComplete !== true || history.lifecycleClaimCount < 1) {
      return ownerDecision(
        "lease_history_incomplete",
        "The lifecycle lease-attempt history is missing or incomplete. E.V.O. will not advance the task.",
        "Load the complete persisted lease-event history before continuing.",
        { attemptHistory: history }
      );
    }
    if (history.lifecycleClaimCount >= maxLifecycleClaims) {
      return ownerDecision(
        "lifecycle_claim_limit_reached",
        "The task reached the bounded lifecycle invocation limit. E.V.O. stopped rather than retry indefinitely.",
        "Review the task history and explicitly decide whether to resume it.",
        { attemptHistory: history, maxLifecycleClaims }
      );
    }
    return {
      decision: "resume_lifecycle",
      reason: "safe_read_only_lifecycle_state",
      ownerMessage: "This task is in a non-writing lifecycle state and can advance one bounded step.",
      nextStep: "Run one pinned inspection, deterministic planning, or provider-gated proposal step.",
      automaticWriteReplay: false,
      attemptHistory: history
    };
  }

  if (!ACTIVE_STATES.has(task.state)) {
    return invalid("unsupported_recovery_state");
  }

  if (activeLease) {
    return {
      decision: "wait",
      reason: "lease_still_active",
      ownerMessage: "Another worker still holds an unexpired lease. This invocation must not compete with it.",
      nextStep: "Wait for the current lease to expire or for its owner to release it.",
      automaticWriteReplay: false,
      attemptHistory: history
    };
  }

  if (leaseHistoryComplete !== true || history.claimCount < 1) {
    return ownerDecision(
      "lease_history_incomplete",
      "The lease-attempt history is missing or cannot be proven complete. E.V.O. will not assume this is the first recovery attempt.",
      "Load the complete persisted lease-event history before considering recovery.",
      { attemptHistory: history }
    );
  }

  if (history.claimCount >= maxClaims) {
    return ownerDecision(
      "recovery_claim_limit_reached",
      "The task has reached the bounded recovery-claim limit. E.V.O. stopped rather than retry indefinitely.",
      "Review the attempt history and decide whether a new supervised attempt is justified.",
      { attemptHistory: history, maxClaims }
    );
  }

  if (task.state === "executing") {
    const approvals = Array.isArray(task.approvals) ? task.approvals : [];
    const approval = approvals.findLast(item =>
      record(item) &&
      item.scope === "exact-code-task" &&
      item.approvedBy === task.requestedBy &&
      item.taskHash === task.proposalHash &&
      item.baseRef === task.baseRef &&
      item.baseSha === (task.baseSha ?? null) &&
      item.consumed === true &&
      validDate(item.consumedAt) &&
      Number.isFinite(item.expiresAt) &&
      timeMs(item.consumedAt) < item.expiresAt
    );
    if (!approval || typeof task.proposalHash !== "string" || !/^[a-f0-9]{64}$/.test(task.proposalHash)) {
      return ownerDecision(
        "exact_approval_not_proven",
        "The task is in the pre-write execution state, but its exact consumed owner approval could not be verified.",
        "Review the approval record and proposal hash; do not replay the write.",
        { attemptHistory: history }
      );
    }
    return {
      decision: "resume_prewrite_execution",
      reason: "safe_prewrite_state",
      ownerMessage: "The task stopped before the persisted write boundary. Its exact consumed approval and event history are intact.",
      nextStep: "A new fenced worker may resume the bounded execution attempt.",
      automaticWriteReplay: false,
      attemptHistory: history
    };
  }

  const evidence = task.result?.hostedExecution;
  const checkpoint = validatePersistedHostedCheckpoint(task);
  if (checkpoint.valid === true && record(evidence) &&
      ["verified", "tests_failed"].includes(evidence.status)) {
    return {
      decision: "finalize_verified_checkpoint",
      reason: "verified_persisted_checkpoint",
      ownerMessage: "Complete test evidence is already persisted and independently validated. Recovery can finalize the task without repeating file writes or tests.",
      nextStep: "Finalize the saved checkpoint under a new fenced lease.",
      automaticWriteReplay: false,
      attemptHistory: history
    };
  }

  return ownerDecision(
    evidence?.status === "execution_started" ? "ambiguous_write_boundary" : "checkpoint_not_trusted",
    evidence?.status === "execution_started"
      ? "The worker stopped after entering the write boundary but before trustworthy test evidence was saved. Replaying could duplicate a write, so E.V.O. stopped."
      : "The task is in testing, but the saved checkpoint is missing or failed integrity validation. E.V.O. will not rerun the write.",
    "Inspect the isolated-worktree outcome and persisted evidence, then explicitly decide whether to cancel or create a new approved task.",
    { checkpointReason: String(checkpoint.reason || "checkpoint_not_trusted").slice(0, 160), attemptHistory: history }
  );
}

export const ENGINEERING_RECOVERY_POLICY = Object.freeze({
  maxClaims: DEFAULT_MAX_CLAIMS,
  maxLifecycleClaims: DEFAULT_MAX_LIFECYCLE_CLAIMS,
  maxLeaseEvents: MAX_LEASE_EVENTS,
  autoReplayWrites: false,
  requiresValidTaskEventChain: true,
  requiresCompleteDurableTaskEventHistory: true,
  requiresIndependentCheckpointValidation: true,
  checkpointVerifier: "hosted-engineering-executor",
  terminalStates: Object.freeze([...TERMINAL_STATES]),
  recoverableStates: Object.freeze([...ACTIVE_STATES])
});
