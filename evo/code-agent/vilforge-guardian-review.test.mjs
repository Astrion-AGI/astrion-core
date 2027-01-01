import test from "node:test";
import assert from "node:assert/strict";
import { generateKeyPairSync, sign } from "node:crypto";
import { createVilforgeContinuumMission, appendVilforgeMissionEvent } from "./vilforge-continuum.mjs";
import {
  requestVilforgeGuardianReview,
  verifyVilforgeGuardianReviewReceipt,
  VILFORGE_GUARDIAN_POLICY
} from "./vilforge-guardian-review.mjs";

const task = {
  taskId: "inferno-task-0001",
  repository: "Astrion-AGI/astrion-core",
  objective: "Verify the INFERNO R engineering increment.",
  proposal: { hash: "c".repeat(64) }
};
const sourceCommit = "a".repeat(40);
const evidenceHash = "b".repeat(64);
const at = "2027-01-01T12:00:00.000Z";
const reviewerId = "astrion-independent-guardian";
const policyVersion = "vilforge-guardian-v1";
const { publicKey, privateKey } = generateKeyPairSync("ed25519");
const publicPem = publicKey.export({ type: "spki", format: "pem" });
const canonical = value => Array.isArray(value) ? "[" + value.map(canonical).join(",") + "]" :
  value && typeof value === "object" ? "{" + Object.keys(value).sort().map(k => JSON.stringify(k) + ":" + canonical(value[k])).join(",") + "}" : JSON.stringify(value);

function makeStore() {
  let mission = createVilforgeContinuumMission({ taskId: task.taskId, baseSha: sourceCommit, at });
  return {
    async get() { return structuredClone(mission); },
    async appendStageUpdates({ taskId, baseSha, stageUpdates, at }) {
      for (const update of stageUpdates) mission = appendVilforgeMissionEvent(mission, {
        ...update, taskId, sourceCommit: baseSha, at
      });
      return structuredClone(mission);
    }
  };
}
function makeReviewer({ mutate = null, invalidSignature = false } = {}) {
  return {
    async review(context) {
      const payload = {
        schemaVersion: 1, missionId: context.missionId, taskId: context.taskId,
        sourceCommit: context.sourceCommit, taskHash: context.taskHash,
        evidenceHash: context.evidenceHash, missionRevision: context.missionRevision,
        missionHeadHash: context.missionHeadHash, reviewerId, policyVersion,
        issuedAt: at, decision: "pass", authority: "none"
      };
      mutate?.(payload);
      const signature = sign(null, Buffer.from(canonical(payload)), privateKey).toString("base64");
      return { payload, signature: invalidSignature ? signature.slice(0, -4) + "AAAA" : signature };
    }
  };
}

test("records a pinned, signed independent review in the append-only mission chain", async () => {
  const missionStore = makeStore();
  const receipt = await requestVilforgeGuardianReview({
    task, sourceCommit, evidenceHash, reviewer: makeReviewer(),
    reviewerPublicKey: publicPem, expectedReviewerId: reviewerId,
    expectedPolicyVersion: policyVersion, missionStore, at
  });
  assert.match(receipt.artifactHash, /^[a-f0-9]{64}$/);
  assert.equal(receipt.reviewerId, reviewerId);
  const verified = await verifyVilforgeGuardianReviewReceipt({
    task, sourceCommit, evidenceHash, missionStore, reviewerPublicKey: publicPem,
    expectedReviewerId: reviewerId, expectedPolicyVersion: policyVersion
  });
  assert.equal(verified.verified, true);
  assert.equal(verified.authority, "none");
});

test("rejects wrong reviewer identity, policy, signature and task/evidence binding", async () => {
  const missionStore = makeStore();
  await assert.rejects(requestVilforgeGuardianReview({
    task, sourceCommit, evidenceHash,
    reviewer: makeReviewer({ mutate: payload => { payload.reviewerId = "untrusted-provider"; } }),
    reviewerPublicKey: publicPem, expectedReviewerId: reviewerId,
    expectedPolicyVersion: policyVersion, missionStore, at
  }), /unsigned, stale, mismatched/);
  await assert.rejects(requestVilforgeGuardianReview({
    task, sourceCommit, evidenceHash, reviewer: makeReviewer({ invalidSignature: true }),
    reviewerPublicKey: publicPem, expectedReviewerId: reviewerId,
    expectedPolicyVersion: policyVersion, missionStore, at
  }), /unsigned, stale, mismatched/);
  await assert.rejects(verifyVilforgeGuardianReviewReceipt({
    task, sourceCommit, evidenceHash: "d".repeat(64), missionStore,
    reviewerPublicKey: publicPem, expectedReviewerId: reviewerId,
    expectedPolicyVersion: policyVersion
  }), /No valid durable|event chain integrity/i);
});

test("rejects modified durable receipt after retrieval", async () => {
  const missionStore = makeStore();
  await requestVilforgeGuardianReview({
    task, sourceCommit, evidenceHash, reviewer: makeReviewer(),
    reviewerPublicKey: publicPem, expectedReviewerId: reviewerId,
    expectedPolicyVersion: policyVersion, missionStore, at
  });
  const originalGet = missionStore.get;
  missionStore.get = async () => {
    const mission = await originalGet();
    const event = mission.events.find(item => item.type === "guardian_review_receipt_verified");
    event.details.receipt.decision = "pass-with-bypass";
    return mission;
  };
  await assert.rejects(verifyVilforgeGuardianReviewReceipt({
    task, sourceCommit, evidenceHash, missionStore, reviewerPublicKey: publicPem,
    expectedReviewerId: reviewerId, expectedPolicyVersion: policyVersion
  }), /No valid durable|event chain integrity/i);
});

test("policy is fail-closed and grants no authority", () => {
  assert.equal(VILFORGE_GUARDIAN_POLICY.failClosed, true);
  assert.equal(VILFORGE_GUARDIAN_POLICY.privilegedActionsAllowed, false);
  assert.equal(VILFORGE_GUARDIAN_POLICY.verifiesAfterRestart, true);
});
