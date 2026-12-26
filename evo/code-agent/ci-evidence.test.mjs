import test from "node:test";
import assert from "node:assert/strict";
import {
  verifyAstrionCiEvidence,
  REQUIRED_ASTRION_CI_JOBS
} from "./ci-evidence.mjs";

const sha = "a".repeat(40);
const run = {
  id: 12345,
  name: "ASTRION quality checks",
  workflow_id: 455643523,
  path: ".github/workflows/quality.yml",
  repository: { full_name: "Astrion-AGI/astrion-core" },
  event: "pull_request",
  status: "completed",
  conclusion: "success",
  head_sha: sha
};
const jobs = REQUIRED_ASTRION_CI_JOBS.map((name, index) => ({
  id: index + 1, name, status: "completed", conclusion: "success"
}));

test("verifies complete CI evidence for the exact commit", () => {
  const evidence = verifyAstrionCiEvidence({ run, jobs, expectedCommitSha: sha, expectedRepository: "Astrion-AGI/astrion-core" });
  assert.equal(evidence.verified, true);
  assert.equal(evidence.requiredJobCount, 9);
  assert.equal(evidence.commitSha, sha);
  assert.match(evidence.evidenceSha256, /^[a-f0-9]{64}$/);
  assert.equal(evidence.authorizesMerge, false);
  assert.equal(evidence.authorizesDeployment, false);
});

test("rejects incomplete or failing CI", () => {
  assert.throws(() => verifyAstrionCiEvidence({
    run: { ...run, status: "in_progress" }, jobs, expectedCommitSha: sha, expectedRepository: "Astrion-AGI/astrion-core"
  }), /not completed successfully/);
  assert.throws(() => verifyAstrionCiEvidence({
    run, jobs: jobs.slice(1), expectedCommitSha: sha, expectedRepository: "Astrion-AGI/astrion-core"
  }), /missing required jobs/);
  assert.throws(() => verifyAstrionCiEvidence({
    run, jobs: jobs.map((job, i) => i === 0 ? { ...job, conclusion: "failure" } : job),
    expectedCommitSha: sha, expectedRepository: "Astrion-AGI/astrion-core"
  }), /did not all pass/);
});

test("rejects evidence for a different commit or workflow", () => {
  assert.throws(() => verifyAstrionCiEvidence({
    run, jobs, expectedCommitSha: "b".repeat(40), expectedRepository: "Astrion-AGI/astrion-core"
  }), /different commit/);
  assert.throws(() => verifyAstrionCiEvidence({
    run: { ...run, name: "untrusted workflow" }, jobs, expectedCommitSha: sha, expectedRepository: "Astrion-AGI/astrion-core"
  }), /pinned ASTRION quality workflow identity/);
});

test("rejects duplicate job names and unapproved event types", () => {
  assert.throws(() => verifyAstrionCiEvidence({
    run, jobs: [...jobs, jobs[0]], expectedCommitSha: sha, expectedRepository: "Astrion-AGI/astrion-core"
  }), /duplicate job names/);
  assert.throws(() => verifyAstrionCiEvidence({
    run: { ...run, event: "workflow_dispatch" }, jobs, expectedCommitSha: sha, expectedRepository: "Astrion-AGI/astrion-core"
  }), /not an approved/);
});


test("rejects same-name workflows, wrong repository, or wrong workflow path", () => {
  for (const spoof of [
    { ...run, workflow_id: 999 },
    { ...run, path: ".github/workflows/untrusted.yml" },
    { ...run, repository: { full_name: "attacker/fork" } }
  ]) {
    assert.throws(() => verifyAstrionCiEvidence({
      run: spoof, jobs, expectedCommitSha: sha, expectedRepository: "Astrion-AGI/astrion-core"
    }), /pinned ASTRION quality workflow identity|task repository/);
  }
});
