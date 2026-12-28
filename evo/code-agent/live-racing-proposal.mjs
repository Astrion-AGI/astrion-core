import { execFileSync } from "node:child_process";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { createHash } from "node:crypto";
import { createCoordinatorStore } from "../browser-agent/multi-ai-coordinator.mjs";
import { extractReviewExcerpts } from "./source-excerpts.mjs";
import { generateReviewedCodeProposal } from "./coordinated-code-agent.mjs";
import { selectLatestRacingValidationRuns } from "./racing-ci-evidence.mjs";

const repository = "Astrion-AGI/astrion-core";
const sourceDir = process.env.ASTRION_RACING_SOURCE_DIR || "racing-source";
// This ref is the latest validated circuit-factory stack, not the legacy oval branch.
const sourceRef = process.env.ASTRION_RACING_SOURCE_REF || "feat/racing-route-race-progress";
const ALLOWED_SOURCE_REFS = new Set(["feat/racing-ai-wet-traffic-braking", "feat/racing-route-race-progress"]);
const DEFAULT_OBJECTIVE = "Inspect the current generalized ASTRION Racing circuit factory and propose one bounded, highest-impact improvement to circuit geometry, runtime composition, scenery batching, racing-line integration or deterministic validation. Include a measurable regression test. Do not redesign existing interfaces without evidence.";
const objective = String(process.env.ASTRION_RACING_OBJECTIVE || DEFAULT_OBJECTIVE).trim();
if (!objective || objective.length > 1000) throw new Error("ASTRION Racing objective must contain 1–1000 characters.");
if (!ALLOWED_SOURCE_REFS.has(sourceRef) || !/^[A-Za-z0-9._/-]{1,120}$/.test(sourceRef) || sourceRef.includes("..") || sourceRef.startsWith("-")) {
  throw new Error("Invalid Racing source ref.");
}
if (!process.env.GITHUB_TOKEN) throw new Error("GitHub read-only token is required to verify source CI evidence.");

// Exact source set: the shared contract, geometry/runtime stages, batching and their regression.
const relativePaths = [
  "games/astrion-racing/scripts/track/track_definition.gd",
  "games/astrion-racing/scripts/track/track_spline_sampler.gd",
  "games/astrion-racing/scripts/track/track_mesh_generator.gd",
  "games/astrion-racing/scripts/track/track_runoff_generator.gd",
  "games/astrion-racing/scripts/track/scenery_anchor_generator.gd",
  "games/astrion-racing/scripts/track/scenery_batch_planner.gd",
  "games/astrion-racing/scripts/track/track_factory_runtime.gd",
  "games/astrion-racing/tests/track_factory_runtime_regression.gd"
];

const baseSha = execFileSync("git", ["-C", sourceDir, "rev-parse", "HEAD"], { encoding: "utf8" }).trim();
const checkUrl = "https://api.github.com/repos/" + repository + "/commits/" + baseSha + "/check-runs?per_page=100";
const checksResponse = await fetch(checkUrl, {
  headers: {
    authorization: "Bearer " + process.env.GITHUB_TOKEN,
    accept: "application/vnd.github+json",
    "x-github-api-version": "2022-11-28"
  },
  signal: AbortSignal.timeout(15000)
});
if (!checksResponse.ok) throw new Error("Could not verify Racing source CI checks (HTTP " + checksResponse.status + ").");
const checkData = await checksResponse.json();
const racingChecks = selectLatestRacingValidationRuns(checkData.check_runs || []);
const evidence = racingChecks.map(item =>
  item.name + ": " + item.conclusion + " — " + item.html_url + " (source " + baseSha + ")"
);

const rawFiles = await Promise.all(relativePaths.map(async filePath => ({
  path: filePath,
  content: await readFile(path.join(sourceDir, filePath), "utf8")
})));
for (const file of rawFiles) {
  const body = Buffer.from(file.content, "utf8");
  file.sha = createHash("sha1").update(Buffer.concat([
    Buffer.from("blob " + body.length + "\0"), body
  ])).digest("hex");
}
let reviewBudget = 6500;
const excerpts = new Map();
for (const file of [...rawFiles].sort((a, b) => Buffer.byteLength(a.content, "utf8") - Buffer.byteLength(b.content, "utf8"))) {
  const selected = extractReviewExcerpts(file.content, objective, reviewBudget);
  reviewBudget -= selected.reduce((sum, item) => sum + Buffer.byteLength(item, "utf8"), 0);
  excerpts.set(file.path, selected);
}
const sourceSnapshot = {
  repository,
  baseRef: sourceRef,
  baseSha,
  files: rawFiles.map(file => ({ ...file, reviewContent: excerpts.get(file.path) }))
};

const usageDir = path.resolve(".evo-usage");
await mkdir(usageDir, { recursive: true, mode: 0o700 });
const utcDate = new Date().toISOString().slice(0, 10);
for (const usageFile of ["clod-usage.jsonl", "cloudflare-usage.jsonl"]) {
  const usagePath = path.join(usageDir, usageFile);
  let rows = [];
  try { rows = (await readFile(usagePath, "utf8")).split("\n").filter(Boolean); }
  catch (error) { if (error.code !== "ENOENT") throw error; }
  const currentDay = rows.filter(row => {
    try { return JSON.parse(row).date === utcDate; } catch { return false; }
  });
  await writeFile(usagePath, currentDay.length ? currentDay.join("\n") + "\n" : "", { mode: 0o600 });
}

const tempDir = await mkdtemp(path.join(os.tmpdir(), "astrion-circuit-live-review-"));
try {
  const store = createCoordinatorStore({
    filePath: path.join(tempDir, "review-ledger.jsonl"),
    usagePath: path.resolve(".evo-usage/clod-usage.jsonl"),
    cloudflareUsagePath: path.resolve(".evo-usage/cloudflare-usage.jsonl")
  });
  const record = await generateReviewedCodeProposal({
    task: {
      domain: "racing",
      objective,
      context: "Review the generalized circuit production chain from the exact supplied source snapshot: TrackDefinition Dictionary validation/fingerprinting -> TrackSplineSampler -> TrackMeshGenerator road/kerb/barrier/checkpoint geometry -> TrackRunoffGenerator -> SceneryAnchorGenerator -> SceneryBatchPlanner -> TrackFactoryRuntime composition. The supplied runtime regression is the test baseline. Identify interface mismatches, geometric edge cases, determinism/performance risks and missing regression coverage. Reuse existing contracts and generators; do not invent replacement Resource/Node architectures. Preserve original ASTRION identity, Android performance and owner approval boundaries.",
      evidence
    },
    sourceSnapshot,
    env: process.env,
    store
  });

  const artifact = {
    id: record.id,
    generatedAt: record.createdAt,
    status: record.status,
    objective: record.objective,
    repository: record.repository,
    baseRef: record.baseRef,
    baseSha: record.baseSha,
    sourceSnapshotHash: record.sourceSnapshotHash,
    sourceSnapshot: record.sourceSnapshot,
    evidence: record.evidence,
    evidenceHash: record.evidenceHash,
    plan: record.plan,
    planHash: record.planHash,
    proposal: record.proposal,
    proposalHash: record.proposalHash,
    reviewedArtifactHash: record.reviewedArtifactHash,
    decision: record.decision,
    workers: record.workers,
    authority: record.authority
  };
  const artifactPath = path.join(process.env.GITHUB_WORKSPACE || process.cwd(), "astrion-racing-reviewed-proposal.json");
  await writeFile(artifactPath, JSON.stringify(artifact, null, 2) + "\n", { mode: 0o600 });
  console.log(JSON.stringify({
    status: record.status,
    decision: record.decision.status,
    summary: record.decision.summary,
    blockingFindings: record.decision.blockingFindings,
    proposalFiles: record.proposal.files.map(file => ({
      path: file.path,
      operation: file.operation,
      expectedSha: file.expectedSha,
      resultSha: file.resultSha || null
    })),
    baseSha: record.baseSha,
    sourceSnapshotHash: record.sourceSnapshotHash,
    planHash: record.planHash,
    proposalHash: record.proposalHash,
    reviewedArtifactHash: record.reviewedArtifactHash,
    providerModels: {
      planner: record.workers.planner.model,
      reviewer: record.workers.reviewer.model,
      auditor: record.workers.auditor.model,
      finalAuditor: record.workers.finalAuditor.model
    },
    authority: record.authority,
    artifact: artifactPath
  }, null, 2));
} finally {
  await rm(tempDir, { recursive: true, force: true });
}
