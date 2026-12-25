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
  const ci = verifyAstrionCiEvidence({ run, jobs, expectedCommitSha });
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
