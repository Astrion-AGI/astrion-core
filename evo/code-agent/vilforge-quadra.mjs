import { createHash } from "node:crypto";
import {
  generateReviewedCodeProposal,
  attachReviewedProposal
} from "./coordinated-code-agent.mjs";
import { isVilforgeEngineeringTask } from "./vilforge-continuum.mjs";

const PROVIDERS = Object.freeze(["groq", "openrouter", "clod", "cloudflare"]);
const SHA1 = /^[a-f0-9]{40}$/i;
const SHA256 = /^[a-f0-9]{64}$/i;

function digest(value) {
  return createHash("sha256").update(JSON.stringify(value)).digest("hex");
}

function providerContribution(record, provider) {
  const worker = record?.workers?.[{
    groq: "planner",
    openrouter: "reviewer",
    clod: "auditor",
    cloudflare: "finalAuditor"
  }[provider]];
  if (!worker) return { provider, status: "missing", model: null, outputHash: null };
  const output = worker.output ?? null;
  return {
    provider,
    status: worker.status || (output ? "completed" : "pending"),
    model: typeof worker.model === "string" ? worker.model : null,
    outputHash: output === null ? null : digest(output)
  };
}

/**
 * Builds a compact, secret-free, source-bound QUADRA receipt for CONTINUUM.
 * The receipt is an event (stage=null), keeping QUADRA as a permanent
 * intelligence layer without changing the existing VILFORGE stage schema.
 */
export function buildVilforgeQuadraReceipt({
  engineeringTask, codeTask, sourceSnapshot, reviewRecord, at = new Date().toISOString()
} = {}) {
  if (!isVilforgeEngineeringTask(engineeringTask)) {
    throw new Error("QUADRA can only run for a VILFORGE engineering task.");
  }
  if (typeof engineeringTask.taskId !== "string" ||
      !/^[a-z0-9][a-z0-9-]{7,63}$/.test(engineeringTask.taskId) ||
      typeof engineeringTask.requestedBy !== "string" || !engineeringTask.requestedBy.trim()) {
    throw new Error("QUADRA requires an exact engineering task and owner binding.");
  }
  if (!sourceSnapshot || sourceSnapshot.repository !== "Astrion-AGI/astrion-core" ||
      !SHA1.test(sourceSnapshot.baseSha || "") ||
      typeof sourceSnapshot.baseRef !== "string") {
    throw new Error("QUADRA requires the exact ASTRION repository source snapshot.");
  }
  if (!reviewRecord || reviewRecord.repository !== sourceSnapshot.repository ||
      reviewRecord.baseRef !== sourceSnapshot.baseRef ||
      reviewRecord.baseSha !== sourceSnapshot.baseSha) {
    throw new Error("QUADRA review is not bound to the exact VILFORGE source commit.");
  }
  if (codeTask?.ownerId !== engineeringTask.requestedBy) {
    throw new Error("QUADRA owner binding does not match the engineering task.");
  }
  if (reviewRecord.evidenceHash !== digest(codeTask?.evidence || []) ||
      reviewRecord.objective !== codeTask?.objective) {
    throw new Error("QUADRA review evidence or objective does not match the engineering task.");
  }
  const contributions = PROVIDERS.map(provider => providerContribution(reviewRecord, provider));
  const allProvidersPresent = contributions.every(item => item.status === "completed" && SHA256.test(item.outputHash || ""));
  const complete = reviewRecord.status === "reviewed_pending_owner" &&
    allProvidersPresent &&
    reviewRecord.decision?.unanimousModelVote === true &&
    reviewRecord.decision?.reviewerCount === 3 &&
    (reviewRecord.decision?.requiredReviewerCount === undefined || reviewRecord.decision?.requiredReviewerCount === 3) &&
    reviewRecord.decision?.blockingFindings?.length === 0 &&
    reviewRecord.decision?.evidenceGaps?.length === 0 &&
    SHA256.test(reviewRecord.sourceSnapshotHash || "") &&
    SHA256.test(reviewRecord.planHash || "") &&
    SHA256.test(reviewRecord.proposalHash || "") &&
    SHA256.test(reviewRecord.reviewedArtifactHash || "");
  return {
    type: complete ? "quadra_panel_completed" : "quadra_panel_pending",
    taskId: engineeringTask.taskId,
    stage: null,
    status: complete ? "completed" : "in_progress",
    artifactHash: complete ? reviewRecord.reviewedArtifactHash : digest({
      reviewId: reviewRecord.id || null,
      sourceSnapshotHash: reviewRecord.sourceSnapshotHash || null,
      evidenceHash: reviewRecord.evidenceHash || null,
      contributions
    }),
    sourceCommit: sourceSnapshot.baseSha,
    at,
    details: {
      subsystem: "ASTRION_QUADRA",
      missionId: "astrion-inferno-r",
      ownerId: engineeringTask.requestedBy,
      reviewRecordId: reviewRecord.id || null,
      reviewStatus: reviewRecord.status || "unknown",
      sourceSnapshotHash: reviewRecord.sourceSnapshotHash || null,
      evidenceHash: reviewRecord.evidenceHash || null,
      planHash: reviewRecord.planHash || null,
      proposalHash: reviewRecord.proposalHash || null,
      reviewedArtifactHash: reviewRecord.reviewedArtifactHash || null,
      reviewerCount: reviewRecord.decision?.reviewerCount ?? 0,
      requiredReviewerCount: reviewRecord.decision?.requiredReviewerCount ?? 3,
      unanimousModelVote: reviewRecord.decision?.unanimousModelVote === true,
      evidenceGaps: Array.isArray(reviewRecord.decision?.evidenceGaps)
        ? reviewRecord.decision.evidenceGaps.slice(0, 12) : [],
      contributions,
      authority: {
        mayWriteFiles: false,
        mayExecute: false,
        mayApprove: false,
        ownerApprovalRequired: true
      }
    }
  };
}

/**
 * Permanent VILFORGE planning entry point for QUADRA.
 * It reuses the existing four-provider coordinator, binds its result to the
 * owner/task/source, and persists the receipt before returning any proposal
 * to the caller. A missing provider, incomplete panel or unavailable
 * CONTINUUM store leaves the task unmodified and non-executable.
 */
export async function runVilforgeQuadra({
  engineeringTask,
  codeTask,
  sourceSnapshot,
  missionStore,
  coordinatorStore,
  env = process.env,
  fetchImpl = fetch,
  now = () => new Date()
} = {}) {
  if (!missionStore || typeof missionStore.appendStageUpdates !== "function") {
    throw new Error("QUADRA requires the durable VILFORGE CONTINUUM mission store.");
  }
  if (!isVilforgeEngineeringTask(engineeringTask) ||
      engineeringTask.state !== "planning" ||
      engineeringTask.repository !== "Astrion-AGI/astrion-core" ||
      engineeringTask.requestedBy !== codeTask?.ownerId) {
    throw new Error("QUADRA requires a planning VILFORGE task with an exact owner binding.");
  }
  if (!sourceSnapshot || sourceSnapshot.repository !== engineeringTask.repository ||
      sourceSnapshot.baseRef !== engineeringTask.baseRef ||
      sourceSnapshot.baseSha !== (engineeringTask.proposalBaseSha || engineeringTask.baseSha)) {
    throw new Error("QUADRA source snapshot does not match the exact VILFORGE task base.");
  }

  const reviewRecord = await generateReviewedCodeProposal({
    task: {
      domain: "racing",
      objective: codeTask.objective,
      context: codeTask.context || "",
      evidence: codeTask.evidence || [],
      ...(codeTask.repair ? { repair: codeTask.repair } : {})
    },
    sourceSnapshot,
    env,
    fetchImpl,
    ...(coordinatorStore ? { store: coordinatorStore } : {}),
    now
  });

  const receipt = buildVilforgeQuadraReceipt({
    engineeringTask, codeTask, sourceSnapshot, reviewRecord, at: now().toISOString()
  });
  // CONTINUUM is authoritative: do not expose an owner-reviewable proposal
  // until the exact contribution receipt is durably appended.
  await missionStore.appendStageUpdates({
    taskId: engineeringTask.taskId,
    baseSha: sourceSnapshot.baseSha,
    stageUpdates: [receipt],
    at: receipt.at
  });

  if (receipt.status !== "completed") {
    return {
      status: "awaiting_provider_review",
      engineeringTask,
      reviewRecord,
      receipt,
      proposalEligibleForOwnerReview: false
    };
  }

  const reviewedTask = attachReviewedProposal(engineeringTask, reviewRecord, {
    actor: "astrion-quadra",
    at: receipt.at
  });
  const quadraReview = {
    reviewRecordId: reviewRecord.id,
    reviewedArtifactHash: reviewRecord.reviewedArtifactHash,
    sourceSnapshotHash: reviewRecord.sourceSnapshotHash,
    evidenceHash: reviewRecord.evidenceHash,
    planHash: reviewRecord.planHash,
    proposalHash: reviewRecord.proposalHash,
    baseSha: sourceSnapshot.baseSha,
    unanimousModelVote: true,
    requiredProviders: [...PROVIDERS],
    contributions: receipt.details.contributions
  };
  reviewedTask.quadraReview = quadraReview;
  return {
    status: "reviewed_pending_owner",
    engineeringTask: reviewedTask,
    reviewRecord,
    receipt,
    proposalEligibleForOwnerReview: true
  };
}

export const VILFORGE_QUADRA_POLICY = Object.freeze({
  missionId: "astrion-inferno-r",
  providers: PROVIDERS,
  usesExistingFourProviderCoordinator: true,
  requiresAllFourProviders: true,
  requiresDurableContinuumReceipt: true,
  requiresGuardianIndependently: true,
  requiresOwnerApproval: true,
  mayWriteFiles: false,
  mayExecute: false,
  mayApprove: false,
  paidFallback: false
});


/** Fail-closed FORGE gate: only a complete QUADRA panel bound to this exact task may proceed. */
export function assertVilforgeQuadraReview(task) {
  const review = task?.quadraReview;
  if (!isVilforgeEngineeringTask(task) ||
      !review || typeof review !== "object" ||
      review.unanimousModelVote !== true ||
      review.baseSha !== (task.proposalBaseSha || task.baseSha) ||
      review.proposalHash !== task.proposalHash ||
      !SHA256.test(review.reviewedArtifactHash || "") ||
      !SHA256.test(review.sourceSnapshotHash || "") ||
      !SHA256.test(review.evidenceHash || "") ||
      !SHA256.test(review.planHash || "") ||
      typeof review.reviewRecordId !== "string" || !review.reviewRecordId.trim() ||
      !Array.isArray(review.requiredProviders) ||
      JSON.stringify(review.requiredProviders) !== JSON.stringify(PROVIDERS) ||
      !Array.isArray(review.contributions) || review.contributions.length !== PROVIDERS.length) {
    throw new Error("VILFORGE FORGE is blocked: a complete source-bound QUADRA review receipt is required.");
  }
  for (let index = 0; index < PROVIDERS.length; index++) {
    const contribution = review.contributions[index];
    if (contribution?.provider !== PROVIDERS[index] ||
        contribution.status !== "completed" ||
        !SHA256.test(contribution.outputHash || "") ||
        typeof contribution.model !== "string" || !contribution.model.trim()) {
      throw new Error("VILFORGE FORGE is blocked: QUADRA provider contribution is missing or invalid.");
    }
  }
  return true;
}
