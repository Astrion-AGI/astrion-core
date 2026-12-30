import {
  createDmpSprintFromFounderTask,
  claimRunnableTasks,
  verifySprintSnapshot
} from "./dual-mission-runtime.mjs";

/**
 * Build a deterministic, side-effect-free orchestration plan on top of DMP.
 *
 * This module validates the founder/maintenance DAG and previews the next
 * bounded schedule. It does not persist leases, call models, execute tools,
 * create branches, write files, or publish work.
 */
export function createOrchestratorPlan({
  sprintId,
  ownerId = null,
  founderMission,
  registry,
  agentImprovementMissionId,
  agentImprovementTaskId,
  agentImprovementObjective,
  cursor = 0,
  excludedRoles = [],
  agentImprovementKind = "manual",
  agentImprovementPayload = {},
  agentImprovementTasks = null,
  maxConcurrency = 2,
  primaryReservedSlots = 1,
  now = Date.now(),
  createdAt = new Date(now).toISOString()
} = {}) {
  if (!Number.isFinite(now) || !Number.isFinite(Date.parse(createdAt))) {
    throw new Error("Orchestration preview time is invalid.");
  }

  const built = createDmpSprintFromFounderTask({
    sprintId,
    ownerId,
    founderMission,
    registry,
    agentImprovementMissionId,
    agentImprovementTaskId,
    agentImprovementObjective,
    cursor,
    excludedRoles,
    agentImprovementKind,
    agentImprovementPayload,
    agentImprovementTasks,
    maxConcurrency,
    primaryReservedSlots,
    createdAt
  });
  const sprint = built.sprint;
  verifySprintSnapshot(sprint);

  // Claim against a disposable clone. The returned leases are deliberately
  // reduced to schedule metadata and are never written to a persistent store.
  const preview = claimRunnableTasks(sprint, {
    workerId: "orchestrator-preview",
    now,
    leaseMs: 60_000,
    maxClaims: maxConcurrency
  });
  const taskById = new Map(sprint.tasks.map(task => [task.taskId, task]));
  const readyNow = preview.claimed.map(claim => {
    const task = taskById.get(claim.taskId);
    return {
      taskId: task.taskId,
      track: task.track,
      agentRole: task.agentRole,
      dependencies: [...task.dependencies],
      resourceClaims: [...task.resourceClaims]
    };
  });

  return Object.freeze({
    schemaVersion: 1,
    sprint,
    missionGraph: sprint.tasks.map(task => ({
      taskId: task.taskId,
      track: task.track,
      objective: task.objective,
      agentRole: task.agentRole,
      dependencies: [...task.dependencies],
      resourceClaims: [...task.resourceClaims]
    })),
    schedulePreview: {
      generatedAt: new Date(now).toISOString(),
      maxConcurrency: sprint.maxConcurrency,
      primaryReservedSlots: sprint.primaryReservedSlots,
      readyNow,
      deferredTaskIds: sprint.tasks
        .filter(task => !readyNow.some(item => item.taskId === task.taskId))
        .map(task => task.taskId)
    },
    selectedAgentRole: built.selectedAgentRole,
    skippedAgentRoles: built.skippedAgentRoles,
    nextRotationCursor: built.nextRotationCursor,
    previewOnly: true,
    persistsState: false,
    executesTasks: false,
    externalActionsAllowed: false,
    codeWritesRequireOwnerApproval: true,
    mergeAndDeployAllowed: false
  });
}

export const ORCHESTRATOR_AGENT_POLICY = Object.freeze({
  schemaVersion: 1,
  role: "ORCHESTRATOR",
  implemented: true,
  runnable: false,
  entrypoint: "evo/code-agent/orchestrator-agent.mjs",
  buildsMissionDag: true,
  previewsResourceAwareSchedule: true,
  usesDualMissionRuntime: true,
  persistsState: false,
  executesTasks: false,
  mayWriteCode: false,
  mayPublish: false,
  mayMerge: false,
  mayDeploy: false,
  requiresOwnerApprovalForCodeWrites: true
});
