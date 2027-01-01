const PASS = new Set(["passed", "success", "succeeded"]);
const FAIL = new Set(["failed", "failure", "error"]);
const HASH = /^[a-f0-9]{64}$/;

function timestamp(value) {
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (typeof value === "string") {
    const parsed = Date.parse(value);
    return Number.isFinite(parsed) ? parsed : null;
  }
  return null;
}

function percentile(values, fraction) {
  if (!values.length) return null;
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.max(0, Math.ceil(sorted.length * fraction) - 1)];
}

function taskHasBoundGuardianReceipt(task, sprintId) {
  const receipt = task.guardianReceipt;
  return task.status === "completed" &&
    receipt?.schemaVersion === 1 &&
    receipt.sprintId === sprintId &&
    receipt.taskId === task.taskId &&
    receipt.track === task.track &&
    HASH.test(receipt.auditRecordHash || "");
}

function summarizeTrack(tasks, sprintId) {
  const completed = tasks.filter(task => task.status === "completed");
  return {
    tasks: tasks.length,
    completed: completed.length,
    guardianReceiptedOutputs: completed.filter(task => taskHasBoundGuardianReceipt(task, sprintId)).length,
    blocked: tasks.filter(task => task.status === "blocked").length,
    failed: tasks.filter(task => task.status === "failed").length
  };
}

/**
 * Read-only throughput metrics for a DMP/VILFORGE sprint snapshot.
 * GUARDIAN receipt counts are structural indicators only; callers must still
 * run verifyPersistedSprintCompletionReceipts against the audit store before
 * treating persisted completions as independently verified.
 */
export function summarizeVilforgeThroughput(snapshot, { baseline = null } = {}) {
  if (!snapshot || snapshot.schemaVersion !== 1 || typeof snapshot.sprintId !== "string" ||
      !Array.isArray(snapshot.tasks) || !Array.isArray(snapshot.events)) {
    throw new Error("A versioned DMP sprint snapshot is required.");
  }
  const tasks = snapshot.tasks;
  const invocations = snapshot.events.filter(item => item?.type === "tasks_claimed" &&
    typeof item.actor === "string" && timestamp(item.at) !== null).length;
  const receipted = tasks.filter(task => taskHasBoundGuardianReceipt(task, snapshot.sprintId)).length;
  const waitTimes = [];
  let retryTasks = 0;
  let attemptedTasks = 0;
  let passedTests = 0;
  let failedTests = 0;

  for (const task of tasks) {
    const created = timestamp(task.createdAt);
    const firstLease = (Array.isArray(task.events) ? task.events : [])
      .filter(item => item?.type === "leased")
      .map(item => timestamp(item.at))
      .filter(value => value !== null)
      .sort((a, b) => a - b)[0];
    if (created !== null && firstLease !== undefined && firstLease >= created) waitTimes.push(firstLease - created);

    const attempts = Number.isInteger(task.attempts) && task.attempts > 0 ? task.attempts : 0;
    if (attempts > 0) attemptedTasks++;
    if (attempts > 1) retryTasks++;

    for (const evidence of Array.isArray(task.testEvidence) ? task.testEvidence : []) {
      for (const item of Array.isArray(evidence?.tests) ? evidence.tests : []) {
        const status = String(item?.status || "").toLowerCase();
        if (PASS.has(status)) passedTests++;
        else if (FAIL.has(status)) failedTests++;
      }
    }
  }

  const outputsPerInvocation = invocations > 0 ? receipted / invocations : null;
  const baselineRate = Number.isFinite(baseline?.guardianReceiptedOutputsPerWorkerInvocation) &&
    baseline.guardianReceiptedOutputsPerWorkerInvocation > 0
    ? baseline.guardianReceiptedOutputsPerWorkerInvocation
    : null;
  const validationCount = passedTests + failedTests;
  const tracks = {
    founder_delivery: summarizeTrack(tasks.filter(task => task.track === "founder_delivery"), snapshot.sprintId),
    agent_improvement: summarizeTrack(tasks.filter(task => task.track === "agent_improvement"), snapshot.sprintId)
  };

  return {
    schemaVersion: 1,
    sprintId: snapshot.sprintId,
    taskCounts: {
      total: tasks.length,
      queued: tasks.filter(task => task.status === "queued").length,
      leased: tasks.filter(task => task.status === "leased").length,
      running: tasks.filter(task => task.status === "running").length,
      checkpointed: tasks.filter(task => task.status === "checkpointed").length,
      completed: tasks.filter(task => task.status === "completed").length,
      blocked: tasks.filter(task => task.status === "blocked").length,
      failed: tasks.filter(task => task.status === "failed").length
    },
    tracks,
    workerInvocations: invocations,
    guardianReceiptedOutputs: receipted,
    guardianReceiptedOutputsPerWorkerInvocation: outputsPerInvocation,
    baselineComparison: {
      baselineGuardianReceiptedOutputsPerWorkerInvocation: baselineRate,
      changePercent: baselineRate === null || outputsPerInvocation === null
        ? null
        : Number(((outputsPerInvocation - baselineRate) / baselineRate * 100).toFixed(2))
    },
    stageWaitMs: {
      sampleCount: waitTimes.length,
      median: percentile(waitTimes, 0.5),
      p95: percentile(waitTimes, 0.95),
      maximum: waitTimes.length ? Math.max(...waitTimes) : null
    },
    retryRate: attemptedTasks ? Number((retryTasks / attemptedTasks).toFixed(4)) : null,
    validation: {
      passed: passedTests,
      failed: failedTests,
      passRate: validationCount ? Number((passedTests / validationCount).toFixed(4)) : null
    },
    measurementNotes: [
      "Worker invocations are counted from persisted tasks_claimed sprint events.",
      "Stage wait is task creation to first lease; it is not a full per-stage latency trace.",
      "Retry rate is tasks with more than one lease attempt divided by attempted tasks.",
      "GUARDIAN-receipted outputs are structurally bound receipts, not cryptographically revalidated here."
    ]
  };
}
