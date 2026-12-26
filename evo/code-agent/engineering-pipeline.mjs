import { transitionEngineeringTask } from "./engineering-orchestrator.mjs";
import { applyApprovedEngineeringProposal } from "./approved-execution.mjs";
import { verifyAstrionCiEvidence } from "./ci-evidence.mjs";

export async function beginApprovedEngineeringExecution(input = {}) {
  const execution = await applyApprovedEngineeringProposal(input);
  const task = transitionEngineeringTask(execution.task, {
    to: "testing",
    actor: "evo-ci-controller",
    message: "Approved code proposal committed to an isolated task branch; awaiting commit-bound CI evidence.",
    evidence: {
      branch: execution.branch,
      commitSha: execution.commitSha,
      treeSha: execution.treeSha,
      baseCommitSha: execution.baseCommitSha,
      changedFiles: execution.changedFiles,
      approvalConsumed: execution.approvalConsumed,
      testsExecuted: false
    }
  });
  return Object.freeze({ task, execution });
}

export function finalizeEngineeringTaskWithCiEvidence({ task, run, jobs } = {}) {
  if (!task || task.state !== "testing") throw new Error("Only a task in testing state can accept CI evidence.");
  const expectedCommitSha = task.result?.commitSha;
  if (typeof expectedCommitSha !== "string") throw new Error("The testing task has no recorded execution commit.");
  const ci = verifyAstrionCiEvidence({ run, jobs, expectedCommitSha, expectedRepository: task.repository });
  const completed = transitionEngineeringTask(task, {
    to: "ready_for_review",
    actor: "evo-ci-verifier",
    message: "All required ASTRION quality checks passed for the exact execution commit.",
    evidence: { ...task.result, ci }
  });
  return Object.freeze({
    task: completed,
    ci,
    readyForOwnerReview: true,
    pullRequestCreated: false,
    merged: false,
    deployed: false
  });
}

export async function finalizeEngineeringTaskFromGitHub({ task, runId, ciReader } = {}) {
  if (!task || task.state !== "testing") throw new Error("Only a task in testing state can fetch CI evidence.");
  if (!ciReader || typeof ciReader.fetchEvidence !== "function") {
    throw new Error("A read-only GitHub CI evidence reader is required.");
  }
  let selectedRunId = runId;
  if (selectedRunId === undefined && typeof ciReader.findLatestQualityRun === "function") {
    const latest = await ciReader.findLatestQualityRun({
      repository: task.repository,
      commitSha: task.result?.commitSha
    });
    if (latest.status !== "completed") {
      const error = new Error("The ASTRION quality workflow is still " + String(latest.status || "pending") + " for the exact execution commit.");
      error.code = "ASTRION_CI_PENDING";
      error.statusCode = 503;
      throw error;
    }
    selectedRunId = latest.runId;
  }
  if (!Number.isSafeInteger(selectedRunId) || selectedRunId < 1) throw new Error("A valid CI run ID is required for commit-bound finalization.");
  const { run, jobs } = await ciReader.fetchEvidence({
    repository: task.repository,
    runId: selectedRunId
  });
  return finalizeEngineeringTaskWithCiEvidence({ task, run, jobs });
}

export const ENGINEERING_PIPELINE_POLICY = Object.freeze({
  executionRequiresExactOwnerApproval: true,
  testingRequiresCommitBoundCiEvidence: true,
  requiredCiWorkflow: "ASTRION quality checks",
  requiredCiJobCount: 9,
  taskTerminalSuccessState: "ready_for_review",
  mayCreatePullRequest: false,
  mayMerge: false,
  mayDeploy: false
});
