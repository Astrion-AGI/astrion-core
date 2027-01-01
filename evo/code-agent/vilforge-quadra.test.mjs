import test from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import {
  buildVilforgeQuadraReceipt,
  assertVilforgeQuadraReview,
  VILFORGE_QUADRA_POLICY
} from "./vilforge-quadra.mjs";

const digest = value => createHash("sha256").update(JSON.stringify(value)).digest("hex");
const sha1 = "a".repeat(40);
const sha256 = "b".repeat(64);

function fixture({ complete = true } = {}) {
  const evidence = ["VIE evidence: measured braking distance"];
  const engineeringTask = {
    taskId: "inferno-r-task-0001",
    requestedBy: "owner-123",
    repository: "Astrion-AGI/astrion-core",
    objective: "Improve INFERNO R braking stability",
    proposal: { files: [{ path: "games/astrion-racing/vehicle.gd" }] }
  };
  const codeTask = {
    ownerId: "owner-123",
    objective: engineeringTask.objective,
    evidence
  };
  const sourceSnapshot = {
    repository: "Astrion-AGI/astrion-core",
    baseRef: "main",
    baseSha: sha1,
    files: []
  };
  const worker = output => ({ model: "test-model", output });
  const reviewRecord = {
    id: "quadra-review-1",
    status: complete ? "reviewed_pending_owner" : "awaiting_provider_review",
    objective: codeTask.objective,
    repository: sourceSnapshot.repository,
    baseRef: sourceSnapshot.baseRef,
    baseSha: sourceSnapshot.baseSha,
    evidenceHash: digest(evidence),
    sourceSnapshotHash: sha256,
    planHash: sha256,
    proposalHash: sha256,
    reviewedArtifactHash: sha256,
    decision: {
      unanimousModelVote: complete,
      reviewerCount: complete ? 3 : 2,
      requiredReviewerCount: 3,
      blockingFindings: [],
      evidenceGaps: []
    },
    workers: {
      planner: worker({ summary: "Plan" }),
      reviewer: worker({ approvedForHumanReview: complete }),
      auditor: worker({ approvedForHumanReview: complete }),
      finalAuditor: complete
        ? worker({ approvedForHumanReview: true })
        : { model: "test-model", status: "pending" }
    }
  };
  return { engineeringTask, codeTask, sourceSnapshot, reviewRecord };
}

test("records all four QUADRA contributions as a source-bound CONTINUUM event", () => {
  const value = fixture();
  const receipt = buildVilforgeQuadraReceipt(value);
  assert.equal(receipt.type, "quadra_panel_completed");
  assert.equal(receipt.status, "completed");
  assert.equal(receipt.stage, null);
  assert.equal(receipt.sourceCommit, sha1);
  assert.equal(receipt.details.subsystem, "ASTRION_QUADRA");
  assert.deepEqual(receipt.details.contributions.map(item => item.provider),
    ["groq", "openrouter", "clod", "cloudflare"]);
  assert.equal(receipt.details.authority.mayExecute, false);
  assert.equal(receipt.details.authority.mayApprove, false);
});

test("incomplete provider panel remains in progress and cannot be owner-reviewed", () => {
  const value = fixture({ complete: false });
  const receipt = buildVilforgeQuadraReceipt(value);
  assert.equal(receipt.type, "quadra_panel_pending");
  assert.equal(receipt.status, "in_progress");
  assert.equal(receipt.details.unanimousModelVote, false);
});

test("rejects owner mismatch", () => {
  const value = fixture();
  value.codeTask.ownerId = "different-owner";
  assert.throws(() => buildVilforgeQuadraReceipt(value), /owner binding/i);
});

test("rejects source commit mismatch", () => {
  const value = fixture();
  value.reviewRecord.baseSha = "c".repeat(40);
  assert.throws(() => buildVilforgeQuadraReceipt(value), /exact VILFORGE source commit/i);
});

test("policy requires four providers, durable CONTINUUM and owner approval", () => {
  assert.deepEqual(VILFORGE_QUADRA_POLICY.providers,
    ["groq", "openrouter", "clod", "cloudflare"]);
  assert.equal(VILFORGE_QUADRA_POLICY.requiresAllFourProviders, true);
  assert.equal(VILFORGE_QUADRA_POLICY.requiresDurableContinuumReceipt, true);
  assert.equal(VILFORGE_QUADRA_POLICY.requiresOwnerApproval, true);
  assert.equal(VILFORGE_QUADRA_POLICY.paidFallback, false);
});


test("FORGE gate accepts only the complete QUADRA receipt bound to the approved proposal and base", () => {
  const value = fixture();
  const receipt = buildVilforgeQuadraReceipt(value);
  const task = {
    repository: "Astrion-AGI/astrion-core",
    objective: "Build ASTRION INFERNO R through VILFORGE.",
    proposal: { files: [{ path: "games/astrion-racing/vehicle.gd" }] },
    proposalHash: sha256,
    proposalBaseSha: sha1,
    quadraReview: {
      reviewRecordId: "quadra-review-1",
      reviewedArtifactHash: sha256,
      sourceSnapshotHash: sha256,
      evidenceHash: sha256,
      planHash: sha256,
      proposalHash: sha256,
      baseSha: sha1,
      unanimousModelVote: true,
      requiredProviders: ["groq", "openrouter", "clod", "cloudflare"],
      contributions: receipt.details.contributions
    }
  };
  assert.equal(assertVilforgeQuadraReview(task), true);
  task.quadraReview.proposalHash = "d".repeat(64);
  assert.throws(() => assertVilforgeQuadraReview(task), /QUADRA review receipt/i);
});

test("FORGE gate blocks a missing QUADRA receipt", () => {
  const task = {
    repository: "Astrion-AGI/astrion-core",
    objective: "Build ASTRION INFERNO R through VILFORGE.",
    proposal: { files: [{ path: "games/astrion-racing/vehicle.gd" }] }
  };
  assert.throws(() => assertVilforgeQuadraReview(task), /QUADRA review receipt/i);
});
