import { createHash } from "node:crypto";
import { attachEngineeringPlan, attachEngineeringProposal, transitionEngineeringTask, validateEngineeringPlan } from "./engineering-orchestrator.mjs";
import { createAutonomyMission, evaluateAutonomyAction } from "./autonomy-kernel.mjs";
const REPOSITORY = "Astrion-AGI/astrion-core";
const ACTOR = "evo-lifecycle";
function missionFor(task) {
  const suffix = createHash("sha256").update(task.taskId).digest("hex").slice(0, 16);
  return createAutonomyMission({ missionId: "evo-life-" + suffix, repository: task.repository, baseRef: task.baseRef, objective: task.objective });
}
function validateStored(stored) {
  if (!stored || !stored.snapshot || stored.snapshot.schemaVersion !== 1 || !Number.isInteger(stored.revision) ||
      stored.snapshot.revision !== stored.revision || stored.snapshot.repository !== REPOSITORY ||
      typeof stored.snapshot.baseSha !== "string" || !/^[a-f0-9]{40}$/i.test(stored.snapshot.baseSha)) throw new Error("A consistent persisted ASTRION task with an exact pinned base commit is required.");
  return stored.snapshot;
}
function boundedInspection(value, task) {
  if (!value || typeof value !== "object" || Array.isArray(value) || value.baseSha !== task.baseSha ||
      typeof value.summary !== "string" || !value.summary.trim() || value.summary.length > 3000 ||
      !Array.isArray(value.relevantFiles) || value.relevantFiles.length > 20 ||
      value.relevantFiles.some(file => typeof file !== "string" ||
        !/^(?:agents|evo|product|research|prototype)\/[A-Za-z0-9._/-]+$/.test(file) || file.includes("..") || file.includes("\\"))) {
    throw new Error("Repository inspection must be bounded and pinned to the task's exact base commit.");
  }
  return { baseSha: value.baseSha, summary: value.summary.trim(), relevantFiles: [...new Set(value.relevantFiles)].sort() };
}
async function persist(store, next, revision) {
  const saved = await store.save(next, revision);
  const snapshot = saved?.snapshot || next, nextRevision = saved?.revision ?? next.revision;
  if (snapshot.revision !== revision + 1 || nextRevision !== revision + 1) throw new Error("E.V.O. lifecycle persistence did not confirm the exact next task revision.");
  return { snapshot, revision: nextRevision };
}
/** Advances one durable task by at most one persisted lifecycle transition. */
export async function advanceEngineeringTask({
  stored, store, inspectRepository, generatePlan, readSnapshots, generateProposal, generateRepairProposal,
  provider = null, freeProviderConfirmed = false, estimatedCostUsd = 0, now = Date.now()
} = {}) {
  if (!store || typeof store.save !== "function") throw new Error("The E.V.O. lifecycle requires durable task storage.");
  const task = validateStored(stored), mission = missionFor(task), revision = stored.revision;
  const saveTransition = async (to, message, evidence = null) => {
    const next = transitionEngineeringTask(task, { to, actor: ACTOR, message, evidence, at: new Date(now).toISOString() });
    const saved = await persist(store, next, revision);
    return { advanced: true, task: saved.snapshot, snapshot: saved.snapshot, revision: saved.revision };
  };
  if (task.state === "queued") {
    const decision = evaluateAutonomyAction({ action: "inspect_repository", mission, task, now });
    if (decision.decision !== "allow") return { advanced: false, waiting: true, reason: decision.reason, state: task.state };
    return saveTransition("inspecting", "E.V.O. accepted the queued task for bounded repository inspection.");
  }
  if (task.state === "inspecting") {
    if (typeof inspectRepository !== "function") return { advanced: false, waiting: true, reason: "repository_inspection_adapter_unavailable", state: task.state };
    const decision = evaluateAutonomyAction({ action: "generate_plan", mission, task, now });
    if (decision.decision !== "allow") return { advanced: false, waiting: true, reason: decision.reason, state: task.state };
    let rawInspection;
    try { rawInspection = await inspectRepository({ task }); }
    catch (error) {
      if (error?.code === "EVO_BASE_REF_MOVED") {
        return saveTransition("blocked", "The task base ref moved after registration; a fresh pinned task is required.", {
          ...(task.result && typeof task.result === "object" ? task.result : {}),
          inspection: { status: "blocked", reason: "base_ref_moved" }
        });
      }
      throw error;
    }
    const inspection = boundedInspection(rawInspection, task);
    return saveTransition("planning", "Pinned repository inspection completed; E.V.O. can now prepare a bounded plan.", {
      inspection, repairAttempt: Number.isInteger(task.result?.repairAttempt) ? task.result.repairAttempt : 0,
      ...(task.result?.repairPending === true ? { repairPending: true } : {})
    });
  }
  if (task.state === "planning") {
    if (!Array.isArray(task.plan) || task.plan.length === 0) {
      if (typeof generatePlan !== "function") return { advanced: false, waiting: true, reason: "planning_adapter_unavailable", state: task.state };
      const decision = evaluateAutonomyAction({ action: "generate_plan", mission, task, now });
      if (decision.decision !== "allow") return { advanced: false, waiting: true, reason: decision.reason, state: task.state };
      const plan = validateEngineeringPlan(await generatePlan({ task, inspection: task.result?.inspection || null }));
      const next = attachEngineeringPlan(task, plan, { actor: ACTOR, at: new Date(now).toISOString() });
      const saved = await persist(store, next, revision);
      return { advanced: true, task: saved.snapshot, snapshot: saved.snapshot, revision: saved.revision };
    }
    const repairPending = task.result?.repairPending === true;
    if (task.proposalHash && !repairPending) return saveTransition("awaiting_approval", "The exact code proposal and bounded plan are ready for owner review.");
    const decision = evaluateAutonomyAction({ action: "generate_code_proposal", mission, task, provider, freeProviderConfirmed, estimatedCostUsd, now });
    if (decision.decision !== "allow") return { advanced: false, waiting: true, reason: decision.reason, state: task.state, requiresOwner: true };
    if (typeof readSnapshots !== "function" || (repairPending ? typeof generateRepairProposal !== "function" : typeof generateProposal !== "function")) {
      return { advanced: false, waiting: true, reason: "proposal_adapter_unavailable", state: task.state };
    }
    const files = await readSnapshots({ task, paths: task.result?.inspection?.relevantFiles || [] });
    const previousAttempt = Number.isInteger(task.result?.repairAttempt) ? task.result.repairAttempt : 0;
    const proposal = repairPending
      ? await generateRepairProposal({ goal: task.objective, previousTask: task.proposal, files, testOutput: task.result?.testOutput || "", attempt: previousAttempt + 1 })
      : await generateProposal({ goal: task.objective, files });
    if (!proposal) return saveTransition("blocked", "The coding provider returned no safe proposal; owner review is required before another attempt.", { ...(task.result && typeof task.result === "object" ? task.result : {}), proposalGeneration: "no_safe_change" });
    const next = attachEngineeringProposal(task, proposal, {
      actor: ACTOR, at: new Date(now).toISOString(), repairAttempt: repairPending ? previousAttempt + 1 : previousAttempt, repairPending: false
    });
    const saved = await persist(store, next, revision);
    return { advanced: true, task: saved.snapshot, snapshot: saved.snapshot, revision: saved.revision };
  }
  if (task.state === "repairing") {
    const repairAttempt = Number.isInteger(task.result?.repairAttempt) ? task.result.repairAttempt : 0;
    if (repairAttempt >= 2) return { advanced: false, waiting: true, reason: "repair_attempt_limit_reached", state: task.state, requiresOwner: true };
    return saveTransition("planning", "A bounded repair cycle is ready for a new owner-reviewable proposal.", { ...(task.result && typeof task.result === "object" ? task.result : {}), repairPending: true });
  }
  return {
    advanced: false, waiting: true, state: task.state,
    requiresOwner: ["awaiting_approval", "ready_for_review", "blocked", "failed"].includes(task.state),
    reason: task.state === "executing" || task.state === "testing" ? "hosted_worker_owns_execution_and_testing" : "task_state_requires_no_lifecycle_action"
  };
}
export const ENGINEERING_LIFECYCLE_POLICY = Object.freeze({
  advancesPerInvocation: 1, requiresDurableRevision: true, repositoryInspectionRequiresPinnedBaseSha: true,
  planGenerationRequiresProvider: false, codeProposalRequiresConfirmedZeroCostProvider: true,
  repairAttemptsMax: 2, codeWrites: false, commits: false, pushes: false, pullRequests: false, merges: false, deployments: false
});
