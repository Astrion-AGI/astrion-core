import { createHash } from "node:crypto";

export const ASTRION_QUALITY_WORKFLOW_ID = 455643523;
export const ASTRION_QUALITY_WORKFLOW_PATH = ".github/workflows/quality.yml";

export const REQUIRED_ASTRION_CI_JOBS = Object.freeze([
  "Privileged workflow syntax and policy lint",
  "Supabase API smoke test",
  "Quote calculator tests",
  "Cassia webhook verification tests",
  "Backend validation tests",
  "Prototype source tests",
  "Tenant isolation PostgreSQL tests",
  "E.V.O. Codespace workspace agent tests",
  "E.V.O. repository health reporter tests"
]);

function sha(value, label) {
  if (typeof value !== "string" || !/^[a-f0-9]{40}$/i.test(value)) {
    throw new Error(label + " must be a 40-character Git commit SHA.");
  }
  return value.toLowerCase();
}

export function verifyAstrionCiEvidence({ run, jobs, expectedCommitSha, expectedRepository } = {}) {
  const expected = sha(expectedCommitSha, "Expected commit SHA");
  if (!run || typeof run !== "object" || Array.isArray(run)) throw new Error("A GitHub Actions run record is required.");
  if (run.name !== "ASTRION quality checks" || run.workflow_id !== ASTRION_QUALITY_WORKFLOW_ID || run.path !== ASTRION_QUALITY_WORKFLOW_PATH) throw new Error("CI evidence must come from the pinned ASTRION quality workflow identity.");
  if (typeof expectedRepository !== "string" || !expectedRepository.trim() || run.repository?.full_name?.toLowerCase() !== expectedRepository.toLowerCase()) throw new Error("CI evidence must belong to the task repository.");
  if (!Number.isSafeInteger(run.id) || run.id < 1) throw new Error("CI run ID is invalid.");
  if (!["push", "pull_request"].includes(run.event)) throw new Error("CI evidence event is not an approved repository validation event.");
  if (run.status !== "completed" || run.conclusion !== "success") throw new Error("The ASTRION quality workflow has not completed successfully.");
  const actual = sha(run.head_sha, "CI run head SHA");
  if (actual !== expected) throw new Error("CI evidence belongs to a different commit.");
  if (!Array.isArray(jobs)) throw new Error("A GitHub Actions job list is required.");

  const byName = new Map();
  for (const job of jobs) {
    if (!job || typeof job.name !== "string" || !job.name.trim()) throw new Error("CI evidence contains an invalid job record.");
    if (byName.has(job.name)) throw new Error("CI evidence contains duplicate job names.");
    byName.set(job.name, job);
  }
  const missing = REQUIRED_ASTRION_CI_JOBS.filter(name => !byName.has(name));
  if (missing.length) throw new Error("CI evidence is missing required jobs: " + missing.join(", "));
  const failed = [];
  for (const name of REQUIRED_ASTRION_CI_JOBS) {
    const job = byName.get(name);
    if (job.status !== "completed" || job.conclusion !== "success") failed.push(name);
  }
  if (failed.length) throw new Error("Required CI jobs did not all pass: " + failed.join(", "));

  const summary = REQUIRED_ASTRION_CI_JOBS.map(name => ({
    name,
    id: Number.isSafeInteger(byName.get(name).id) ? byName.get(name).id : null,
    conclusion: "success"
  }));
  const evidence = {
    schemaVersion: 1,
    workflow: run.name,
    runId: run.id,
    event: run.event,
    commitSha: actual,
    conclusion: "success",
    requiredJobCount: summary.length,
    jobs: summary
  };
  const digest = createHash("sha256").update(JSON.stringify(evidence)).digest("hex");
  return Object.freeze({
    ...evidence,
    evidenceSha256: digest,
    verified: true,
    authorizesMerge: false,
    authorizesDeployment: false
  });
}
