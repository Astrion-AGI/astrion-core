import { createHash } from "node:crypto";
import { validateEngineeringPlan } from "./engineering-orchestrator.mjs";
import { validateCodeTask } from "./write-policy.mjs";

const hash = value => createHash("sha256").update(JSON.stringify(value)).digest("hex");
const ALLOWED_RACING_SOURCE_REFS = new Set([
  "feat/racing-ai-wet-traffic-braking",
  "feat/racing-route-race-progress"
]);

export function validateReviewedRacingArtifact(artifact, ownerId) {
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(ownerId || "")) {
    throw new Error("A valid owner-bound ASTRION_EVO_OWNER_ID is required.");
  }
  if (artifact?.status !== "reviewed_pending_owner" || artifact?.decision?.status !== "reviewed_pending_owner") {
    return { eligible: false, reason: "proposal_not_unanimously_reviewed" };
  }
  if (artifact.authority?.mayExecute !== false || artifact.authority?.mayWriteFiles !== false ||
      artifact.authority?.mayApprove !== false || artifact.authority?.requiresOwnerApproval !== true) {
    throw new Error("Proposal authority metadata is unsafe.");
  }
  if (artifact.repository !== "Astrion-AGI/astrion-core" ||
      !ALLOWED_RACING_SOURCE_REFS.has(artifact.baseRef) ||
      !/^[a-f0-9]{40}$/.test(artifact.baseSha || "") ||
      !/^[a-f0-9]{64}$/.test(artifact.sourceSnapshotHash || "") ||
      !/^[a-f0-9]{64}$/.test(artifact.evidenceHash || "") ||
      !/^[a-f0-9]{32}$/.test(artifact.id || "") ||
      !/^[a-f0-9]{64}$/.test(artifact.reviewedArtifactHash || "")) {
    throw new Error("Reviewed proposal source binding is incomplete or outside the Racing allowlist.");
  }
  if (!Array.isArray(artifact.evidence) || !Array.isArray(artifact.plan) ||
      !artifact.proposal || !Array.isArray(artifact.proposal.files) ||
      artifact.sourceSnapshot?.baseSha !== artifact.baseSha ||
      artifact.sourceSnapshot?.baseRef !== artifact.baseRef ||
      artifact.sourceSnapshot?.repository !== artifact.repository) {
    throw new Error("Reviewed proposal is missing exact source, evidence, plan or code proposal content.");
  }
  const sourceSnapshotHash = hash(artifact.sourceSnapshot);
  const evidenceHash = hash(artifact.evidence);
  const plan = validateEngineeringPlan(artifact.plan);
  const planHash = hash(plan);
  const proposal = validateCodeTask(artifact.proposal);
  const proposalHash = hash(proposal);
  const reviewedArtifactHash = hash({
    repository: artifact.repository,
    baseRef: artifact.baseRef,
    baseSha: artifact.baseSha,
    sourceSnapshotHash,
    evidenceHash,
    planHash,
    proposalHash
  });
  if (sourceSnapshotHash !== artifact.sourceSnapshotHash ||
      evidenceHash !== artifact.evidenceHash ||
      planHash !== artifact.planHash ||
      proposalHash !== artifact.proposalHash ||
      reviewedArtifactHash !== artifact.reviewedArtifactHash) {
    throw new Error("Reviewed artifact hashes do not match its exact source, evidence, plan and proposal bytes.");
  }
  return {
    eligible: true,
    taskId: "racing-" + reviewedArtifactHash.slice(0, 24),
    plan,
    proposal
  };
}
