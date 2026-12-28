import { createEngineeringTask, transitionEngineeringTask, attachEngineeringPlan, attachEngineeringProposal } from "./engineering-orchestrator.mjs";
import { EngineeringTaskStore } from "./engineering-store.mjs";
import { readFile } from "node:fs/promises";
import { validateReviewedRacingArtifact } from "./racing-proposal-handoff.mjs";

const artifactPath = process.argv[2] || "astrion-racing-reviewed-proposal.json";
const artifact = JSON.parse(await readFile(artifactPath, "utf8"));
const ownerId = process.env.ASTRION_EVO_OWNER_ID || "";
const supabaseUrl = process.env.ASTRION_SUPABASE_URL || "";
const serviceKey = process.env.ASTRION_SUPABASE_BACKEND_KEY || "";
if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(ownerId)) {
  throw new Error("A valid owner-bound ASTRION_EVO_OWNER_ID secret is required; no task was created.");
}
if (!supabaseUrl.startsWith("https://") || !serviceKey.trim()) {
  throw new Error("Protected Supabase credentials are unavailable; no task was created.");
}
const validation = validateReviewedRacingArtifact(artifact, ownerId);
if (!validation.eligible) {
  console.log(JSON.stringify({ enqueued: false, reason: validation.reason, status: artifact.status, decision: artifact.decision?.status }));
  process.exit(0);
}
const taskId = validation.taskId;
const store = new EngineeringTaskStore({ supabaseUrl, serviceKey });
const existing = await store.get(taskId);
if (existing) {
  if (existing.requested_by !== ownerId || existing.snapshot?.reviewedArtifactHash !== artifact.reviewedArtifactHash) {
    throw new Error("Deterministic task ID already exists with conflicting owner or reviewed artifact.");
  }
  console.log(JSON.stringify({ enqueued: true, idempotent: true, taskId, state: existing.snapshot.state }));
  process.exit(0);
}

let task = createEngineeringTask({
  taskId,
  objective: artifact.objective,
  requestedBy: ownerId,
  repository: artifact.repository,
  baseRef: artifact.baseRef
});
let saved = await store.create(task);
task = saved?.snapshot || task;
let revision = saved?.revision ?? task.revision;

task = transitionEngineeringTask(task, {
  to: "inspecting", actor: "evo-worker",
  message: "Reviewed Racing proposal received; validating exact source-bound artifact."
});
saved = await store.save(task, revision);
task = saved?.snapshot || task;
revision = saved?.revision ?? task.revision;

task = transitionEngineeringTask(task, {
  to: "planning", actor: "evo-worker",
  message: "Exact reviewed source and evidence are ready for proposal attachment."
});
saved = await store.save(task, revision);
task = saved?.snapshot || task;
revision = saved?.revision ?? task.revision;

task = attachEngineeringPlan(task, validation.plan, { actor: "evo-worker" });
saved = await store.save(task, revision);
task = saved?.snapshot || task;
revision = saved?.revision ?? task.revision;

task = attachEngineeringProposal(task, validation.proposal, {
  actor: "evo-worker",
  repairAttempt: 0,
  sourceSnapshotHash: artifact.sourceSnapshotHash,
  baseSha: artifact.baseSha,
  reviewEvidenceHash: artifact.evidenceHash,
  reviewRecordId: artifact.id,
  reviewedArtifactHash: artifact.reviewedArtifactHash
});
saved = await store.save(task, revision);
task = saved?.snapshot || task;
revision = saved?.revision ?? task.revision;

task = transitionEngineeringTask(task, {
  to: "awaiting_approval", actor: "evo-worker",
  message: "Four-provider reviewed proposal is attached and awaiting explicit owner approval."
});
saved = await store.save(task, revision);
task = saved?.snapshot || task;

console.log(JSON.stringify({
  enqueued: true,
  taskId,
  state: task.state,
  revision: task.revision,
  reviewedArtifactHash: task.reviewedArtifactHash,
  requiresOwnerApproval: true,
  sourceCommit: task.proposalBaseSha
}));
