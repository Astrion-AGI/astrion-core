import { createHash } from "node:crypto";
import { validateCodeReadPaths } from "./write-policy.mjs";
import { transitionEngineeringTask } from "./engineering-orchestrator.mjs";

const MAX_SOURCE_BYTES = 200_000;
const ASTRION_REPOSITORY = "Astrion-AGI/astrion-core";

export async function readEngineeringTaskSnapshots({
  payload,
  requestedBy,
  store,
  resolveBaseSha,
  readBlob
} = {}) {
  if (typeof requestedBy !== "string" || !requestedBy.trim()) {
    throw new Error("An authenticated owner is required to read engineering task source.");
  }
  if (!store || typeof store.get !== "function" || typeof store.save !== "function" ||
      typeof resolveBaseSha !== "function" || typeof readBlob !== "function") {
    throw new Error("Pinned source reads require task storage and repository read adapters.");
  }
  const stored = await store.get(payload?.taskId);
  if (!stored || stored.requested_by !== requestedBy) {
    throw new Error("Engineering task was not found for this owner.");
  }
  const task = stored.snapshot;
  if (!task || task.repository !== ASTRION_REPOSITORY) {
    throw new Error("Hosted engineering source reads are restricted to the ASTRION repository.");
  }
  if (!["inspecting", "planning", "repairing"].includes(task.state)) {
    throw new Error("Source snapshots are available only while an engineering task is being inspected, planned or repaired.");
  }

  const paths = validateCodeReadPaths(payload.paths);
  if (typeof task.baseRef !== "string" || !task.baseRef ||
      typeof task.baseSha !== "string" || !/^[a-f0-9]{40}$/i.test(task.baseSha)) {
    throw new Error("The engineering task has no pinned base ref and commit.");
  }

  const currentBaseSha = await resolveBaseSha(task.baseRef);
  if (currentBaseSha !== task.baseSha) {
    const blocked = transitionEngineeringTask(task, {
      to: "blocked",
      actor: "evo-hosted-worker",
      message: "The task base ref moved after registration; a fresh task is required before generating or repairing a proposal."
    });
    await store.save(blocked, stored.revision);
    const error = new Error("The task base ref has moved since registration. Refresh the saved task and create a fresh task.");
    error.code = "EVO_BASE_REF_MOVED";
    throw error;
  }

  const files = [];
  for (const filePath of paths) {
    const content = await readBlob({ baseSha: task.baseSha, path: filePath });
    if (typeof content !== "string") {
      throw new Error("The repository reader returned invalid source content for: " + filePath);
    }
    const bytes = Buffer.byteLength(content, "utf8");
    if (bytes > MAX_SOURCE_BYTES) {
      throw new Error("Source file exceeds the 200 KB read limit: " + filePath);
    }
    const sha = createHash("sha1")
      .update("blob " + bytes + "\0")
      .update(content)
      .digest("hex");
    files.push({ path: filePath, content, sha });
  }

  return {
    taskId: task.taskId,
    baseRef: task.baseRef,
    baseSha: task.baseSha,
    files
  };
}

export const ENGINEERING_SOURCE_READ_LIMITS = Object.freeze({
  maxFiles: 20,
  maxFileBytes: MAX_SOURCE_BYTES,
  repository: ASTRION_REPOSITORY,
  allowedStates: ["inspecting", "planning", "repairing"]
});
