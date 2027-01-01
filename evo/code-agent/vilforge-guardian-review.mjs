import { createHash, createPublicKey, verify as verifySignature } from "node:crypto";
import { appendVilforgeMissionEvent, assertVilforgeContinuumIntegrity } from "./vilforge-continuum.mjs";

const SHA1 = /^[a-f0-9]{40}$/i;
const SHA256 = /^[a-f0-9]{64}$/i;
const SIGNATURE = /^[A-Za-z0-9+/]+={0,2}$/;
const MISSION_ID = "astrion-inferno-r";
const STAGE = "INDEPENDENT_REVIEW";

function canonical(value) {
  if (Array.isArray(value)) return "[" + value.map(canonical).join(",") + "]";
  if (value && typeof value === "object") {
    return "{" + Object.keys(value).sort().map(key => JSON.stringify(key) + ":" + canonical(value[key])).join(",") + "}";
  }
  return JSON.stringify(value);
}
function hash(value) { return createHash("sha256").update(canonical(value)).digest("hex"); }
function requireText(value, label, max = 200) {
  if (typeof value !== "string" || !value.trim() || value.length > max) throw new Error("VILFORGE GUARDIAN requires a valid " + label + ".");
  return value.trim();
}
function publicKeyFingerprint(publicKey) {
  return createHash("sha256").update(createPublicKey(publicKey).export({ type: "spki", format: "der" })).digest("hex");
}
function verifySignedPayload(payload, signature, publicKey) {
  if (!payload || typeof payload !== "object" || Array.isArray(payload) ||
      typeof signature !== "string" || !SIGNATURE.test(signature)) return false;
  try {
    return verifySignature(null, Buffer.from(canonical(payload)), createPublicKey(publicKey), Buffer.from(signature, "base64"));
  } catch { return false; }
}
function validateTask(task, sourceCommit, evidenceHash) {
  if (!task || typeof task !== "object" || !/^[a-z0-9][a-z0-9-]{7,63}$/.test(task.taskId || "") ||
      task.repository !== "Astrion-AGI/astrion-core" || !SHA1.test(sourceCommit || "") || !SHA256.test(evidenceHash || "")) {
    throw new Error("VILFORGE GUARDIAN task/source/evidence binding is invalid.");
  }
}
function expectedPayload({ task, sourceCommit, evidenceHash, missionRevision, missionHeadHash, reviewerId, policyVersion, issuedAt }) {
  return {
    schemaVersion: 1,
    missionId: MISSION_ID,
    taskId: task.taskId,
    sourceCommit: sourceCommit.toLowerCase(),
    taskHash: hash({
      taskId: task.taskId,
      repository: task.repository,
      objective: task.objective,
      proposalHash: task.proposal?.hash || null
    }),
    evidenceHash,
    missionRevision,
    missionHeadHash,
    reviewerId,
    policyVersion,
    issuedAt,
    decision: "pass",
    authority: "none"
  };
}

/**
 * Requests a signed independent review and records the signed receipt in the
 * append-only CONTINUUM chain. The reviewer and verification key are injected
 * separately; provider/model output never supplies its own trust key.
 */
export async function requestVilforgeGuardianReview({
  task, sourceCommit, evidenceHash, reviewer, reviewerPublicKey,
  expectedReviewerId, expectedPolicyVersion, missionStore, at = new Date().toISOString()
} = {}) {
  validateTask(task, sourceCommit, evidenceHash);
  requireText(expectedReviewerId, "pinned reviewer identity", 160);
  requireText(expectedPolicyVersion, "pinned reviewer policy version", 100);
  if (!reviewer || typeof reviewer.review !== "function" ||
      !missionStore || typeof missionStore.get !== "function" ||
      typeof missionStore.appendStageUpdates !== "function" ||
      !reviewerPublicKey) {
    throw new Error("VILFORGE GUARDIAN reviewer, pinned key and durable CONTINUUM store are required.");
  }
  let mission = await missionStore.get(MISSION_ID);
  if (!mission) throw new Error("VILFORGE CONTINUUM mission is not initialized; independent review is blocked.");
  assertVilforgeContinuumIntegrity(mission);
  if (!SHA1.test(mission.baselineCommit || "")) throw new Error("VILFORGE CONTINUUM baseline is invalid.");
  const head = mission.events.at(-1);
  const reviewContext = {
    missionId: MISSION_ID,
    taskId: task.taskId,
    sourceCommit: sourceCommit.toLowerCase(),
    taskHash: hash({ taskId: task.taskId, repository: task.repository, objective: task.objective, proposalHash: task.proposal?.hash || null }),
    evidenceHash,
    missionRevision: mission.revision,
    missionHeadHash: head?.hash || null
  };
  const signed = await reviewer.review(reviewContext);
  const payload = signed?.payload;
  const signature = signed?.signature;
  const reviewerId = requireText(payload?.reviewerId, "receipt reviewer identity", 160);
  const policyVersion = requireText(payload?.policyVersion, "receipt policy version", 100);
  const expected = expectedPayload({
    task, sourceCommit, evidenceHash,
    missionRevision: mission.revision,
    missionHeadHash: head?.hash || null,
    reviewerId: expectedReviewerId,
    policyVersion: expectedPolicyVersion,
    issuedAt: payload?.issuedAt
  });
  if (reviewerId !== expectedReviewerId || policyVersion !== expectedPolicyVersion ||
      !Number.isFinite(Date.parse(payload?.issuedAt || "")) ||
      canonical(payload) !== canonical(expected) ||
      !verifySignedPayload(payload, signature, reviewerPublicKey)) {
    throw new Error("VILFORGE GUARDIAN rejected unsigned, stale, mismatched or non-independent review evidence.");
  }
  const artifactHash = hash({ payload, signature });
  await missionStore.appendStageUpdates({
    taskId: task.taskId,
    baseSha: sourceCommit.toLowerCase(),
    at,
    stageUpdates: [{
      type: "guardian_review_receipt_verified",
      stage: STAGE,
      status: "completed",
      artifactHash,
      sourceCommit: sourceCommit.toLowerCase(),
      details: {
        receipt: payload,
        signature,
        reviewerKeyFingerprint: publicKeyFingerprint(reviewerPublicKey),
        authority: "none"
      }
    }]
  });
  mission = await missionStore.get(MISSION_ID);
  assertVilforgeContinuumIntegrity(mission);
  const event = mission.events.findLast(item =>
    item.type === "guardian_review_receipt_verified" &&
    item.taskId === task.taskId && item.artifactHash === artifactHash
  );
  if (!event || event.status !== "completed" || event.sourceCommit !== sourceCommit.toLowerCase()) {
    throw new Error("VILFORGE GUARDIAN receipt was not durably confirmed in CONTINUUM.");
  }
  return Object.freeze({ artifactHash, missionRevision: mission.revision, eventHash: event.hash, reviewerId, policyVersion });
}

/** Re-verifies a persisted review after worker restart; no in-memory receipt trust. */
export async function verifyVilforgeGuardianReviewReceipt({
  task, sourceCommit, evidenceHash, missionStore, reviewerPublicKey,
  expectedReviewerId, expectedPolicyVersion
} = {}) {
  validateTask(task, sourceCommit, evidenceHash);
  requireText(expectedReviewerId, "pinned reviewer identity", 160);
  requireText(expectedPolicyVersion, "pinned reviewer policy version", 100);
  if (!missionStore || typeof missionStore.get !== "function" || !reviewerPublicKey) {
    throw new Error("VILFORGE GUARDIAN durable receipt verification dependencies are missing.");
  }
  const mission = await missionStore.get(MISSION_ID);
  if (!mission) throw new Error("VILFORGE CONTINUUM mission is unavailable; review verification is blocked.");
  assertVilforgeContinuumIntegrity(mission);
  const taskHash = hash({ taskId: task.taskId, repository: task.repository, objective: task.objective, proposalHash: task.proposal?.hash || null });
  const events = mission.events.filter(item => item.type === "guardian_review_receipt_verified" && item.stage === STAGE && item.taskId === task.taskId);
  for (const event of events.reverse()) {
    const payload = event.details?.receipt;
    const signature = event.details?.signature;
    if (event.status !== "completed" || event.sourceCommit !== sourceCommit.toLowerCase() ||
        event.artifactHash !== hash({ payload, signature }) ||
        event.details?.authority !== "none" ||
        event.details?.reviewerKeyFingerprint !== publicKeyFingerprint(reviewerPublicKey)) continue;
    const expected = {
      schemaVersion: 1, missionId: MISSION_ID, taskId: task.taskId,
      sourceCommit: sourceCommit.toLowerCase(), taskHash, evidenceHash,
      missionRevision: payload?.missionRevision, missionHeadHash: payload?.missionHeadHash,
      reviewerId: expectedReviewerId, policyVersion: expectedPolicyVersion,
      issuedAt: payload?.issuedAt, decision: "pass", authority: "none"
    };
    if (canonical(payload) !== canonical(expected) || !verifySignedPayload(payload, signature, reviewerPublicKey)) continue;
    // The reviewed mission head must be an ancestor of the receipt event, not a fabricated future head.
    const reviewedHeadIndex = mission.events.findIndex(item => item.hash === payload.missionHeadHash);
    const receiptIndex = mission.events.findIndex(item => item.hash === event.hash);
    if (payload.missionRevision !== reviewedHeadIndex || reviewedHeadIndex < 0 || receiptIndex <= reviewedHeadIndex) continue;
    return Object.freeze({
      verified: true, missionId: MISSION_ID, taskId: task.taskId,
      sourceCommit: sourceCommit.toLowerCase(), evidenceHash,
      artifactHash: event.artifactHash, eventHash: event.hash,
      reviewerId: expectedReviewerId, policyVersion: expectedPolicyVersion,
      authority: "none"
    });
  }
  throw new Error("No valid durable GUARDIAN receipt matches this task, source commit and evidence hash.");
}

export const VILFORGE_GUARDIAN_POLICY = Object.freeze({
  requiresPinnedReviewerIdentity: true,
  requiresPinnedEd25519PublicKey: true,
  requiresSignedReview: true,
  requiresExactTaskSourceAndEvidenceBinding: true,
  persistsReceiptInContinuum: true,
  verifiesAfterRestart: true,
  providerOutputHasNoAuthority: true,
  failClosed: true,
  privilegedActionsAllowed: false
});
