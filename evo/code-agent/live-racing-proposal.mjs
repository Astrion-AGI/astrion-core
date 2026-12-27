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
const sourceRef = process.env.ASTRION_RACING_SOURCE_REF || "feat/astrion-racing-foundation";
const objective = "Improve ASTRION Racing AI overtaking with deterministic predictive lane occupancy: project nearby rival and player gaps over a short fixed horizon, avoid predicted lane conflicts, and preserve stable current-lane commitment, traffic braking and repeatability. Add deterministic regression coverage. Do not use randomness, expensive physics, per-frame allocations, or protected Asphalt assets, branding, tracks or UI.";
if (!/^[A-Za-z0-9._/-]{1,120}$/.test(sourceRef) || sourceRef.includes("..") || sourceRef.startsWith("-")) {
  throw new Error("Invalid Racing source ref.");
}
if (!process.env.GITHUB_TOKEN) throw new Error("GitHub read-only token is required to verify source CI evidence.");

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

const relativePaths = [
  "games/astrion-racing/scripts/main.gd",
  "games/astrion-racing/tests/racing_simulation.gd"
];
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

const tempDir = await mkdtemp(path.join(os.tmpdir(), "astrion-racing-live-review-"));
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
      context: "Only modify the exact inspected paths games/astrion-racing/scripts/main.gd and games/astrion-racing/tests/racing_simulation.gd; copy these full paths exactly from repositoryFiles and do not invent or abbreviate paths. The current three-opponent Godot oval-race implementation uses per-driver cyclic speed profiles, curvature-aware apex offsets and tactical lane selection. Improve predictive lane conflict avoidance without randomness or per-frame allocations. Preserve the Samsung Galaxy A07 target. Existing CI evidence is attached and verified against this exact source commit.",
      evidence
    },
    sourceSnapshot,
    env: process.env,
    store
  });

  const artifact = {
    generatedAt: record.createdAt,
    status: record.status,
    objective: record.objective,
    repository: record.repository,
    baseRef: record.baseRef,
    baseSha: record.baseSha,
    sourceSnapshotHash: record.sourceSnapshotHash,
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
