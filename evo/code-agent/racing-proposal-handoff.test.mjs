import test from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { validateEngineeringPlan } from "./engineering-orchestrator.mjs";
import { validateCodeTask } from "./write-policy.mjs";
import { validateReviewedRacingArtifact } from "./racing-proposal-handoff.mjs";

const owner = "9821f7c9-94cd-410a-a252-2a82dd0412de";
const hash = value => createHash("sha256").update(JSON.stringify(value)).digest("hex");

function fixture(baseRef = "feat/racing-ai-wet-traffic-braking") {
  const repository = "Astrion-AGI/astrion-core";
  const baseSha = "a".repeat(40);
  const sourceSnapshot = {
    repository, baseRef, baseSha,
    files: [{ path: "games/astrion-racing/scripts/main.gd", sha: "b".repeat(40), content: "extends Node\n" }]
  };
  const evidence = ["Import and headless scene smoke test: success", "Build Android debug APK: success"];
  const plan = [{ id: "inspect-race-ai", kind: "inspect", description: "Inspect the current opponent AI behavior." }];
  const proposal = {
    objective: "Improve opponent braking response with deterministic regression coverage.",
    files: [{
      path: "games/astrion-racing/scripts/main.gd",
      operation: "update",
      expectedSha: "b".repeat(40),
      content: "extends Node\n# bounded reviewed change\n"
    }]
  };
  const sourceSnapshotHash = hash(sourceSnapshot);
  const evidenceHash = hash(evidence);
  const planHash = hash(validateEngineeringPlan(plan));
  const proposalHash = hash(validateCodeTask(proposal));
  const reviewedArtifactHash = hash({ repository, baseRef, baseSha, sourceSnapshotHash, evidenceHash, planHash, proposalHash });
  return {
    id: "c".repeat(32), status: "reviewed_pending_owner",
    objective: "Improve opponent braking response with deterministic regression coverage.",
    repository, baseRef, baseSha, sourceSnapshot, sourceSnapshotHash,
    evidence, evidenceHash, plan, planHash, proposal, proposalHash, reviewedArtifactHash,
    decision: { status: "reviewed_pending_owner" },
    authority: { mayExecute: false, mayWriteFiles: false, mayApprove: false, requiresOwnerApproval: true }
  };
}

test("accepts a unanimous exact Racing proposal and derives a deterministic task ID", () => {
  const artifact = fixture();
  const result = validateReviewedRacingArtifact(artifact, owner);
  assert.equal(result.eligible, true);
  assert.equal(result.taskId, "racing-" + artifact.reviewedArtifactHash.slice(0, 24));
  assert.equal(result.plan.length, 1);
  assert.equal(result.proposal.files.length, 1);
});


test("accepts the validated generalized circuit-factory source branch", () => {
  const artifact = fixture("feat/racing-route-race-progress");
  const result = validateReviewedRacingArtifact(artifact, owner);
  assert.equal(result.eligible, true);
  assert.equal(artifact.baseRef, "feat/racing-route-race-progress");
});

test("does not enqueue a proposal that is not unanimously reviewed", () => {
  const artifact = fixture();
  artifact.status = "revision_required";
  artifact.decision.status = "revision_required";
  assert.deepEqual(validateReviewedRacingArtifact(artifact, owner), {
    eligible: false, reason: "proposal_not_unanimously_reviewed"
  });
});

test("rejects tampered source, evidence, plan or proposal hashes", () => {
  const artifact = fixture();
  artifact.proposal.files[0].content += "# tampered\n";
  assert.throws(() => validateReviewedRacingArtifact(artifact, owner), /hashes do not match/);
});

test("rejects source branch drift and unsafe authority metadata", () => {
  const wrongBranch = fixture();
  wrongBranch.baseRef = "main";
  assert.throws(() => validateReviewedRacingArtifact(wrongBranch, owner), /outside the Racing allowlist/);
  const unsafe = fixture();
  unsafe.authority.mayExecute = true;
  assert.throws(() => validateReviewedRacingArtifact(unsafe, owner), /authority metadata is unsafe/);
});

test("requires a valid owner identity", () => {
  assert.throws(() => validateReviewedRacingArtifact(fixture(), "not-a-uuid"), /owner-bound/);
});
