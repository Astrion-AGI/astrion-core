import test from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { createEngineeringTask, attachEngineeringPlan, attachEngineeringProposal, recordEngineeringApproval, consumeEngineeringApproval } from "./engineering-orchestrator.mjs";
import { beginApprovedEngineeringExecution, finalizeEngineeringTaskWithCiEvidence, finalizeEngineeringTaskFromGitHub } from "./engineering-pipeline.mjs";
import { REQUIRED_ASTRION_CI_JOBS } from "./ci-evidence.mjs";

const now = Date.now();
const owner = "astrion-owner";
const baseSha = "1".repeat(40);
const treeSha = "2".repeat(40);
const content = "export const value = 1;\n";
const blobSha = createHash("sha1").update("blob " + Buffer.byteLength(content, "utf8") + "\0").update(content, "utf8").digest("hex");
const proposal = { objective: "Update the pipeline fixture.", files: [
  { path: "evo/pipeline-fixture.mjs", operation: "update", expectedSha: blobSha, content: "export const value = 2;\n" }
] };

function taskWithApproval() {
  let task = createEngineeringTask({
    taskId: "pipeline-123456", objective: proposal.objective, requestedBy: owner,
    repository: "Astrion-AGI/astrion-core", baseRef: "main"
  });
  task.state = "planning";
  task = attachEngineeringPlan(task, [
    { id: "inspect", kind: "inspect", description: "Inspect." },
    { id: "implement", kind: "code_generate", description: "Propose." },
    { id: "test", kind: "test", description: "Run CI." },
    { id: "review", kind: "review", description: "Review." }
  ], { actor: owner });
  task = attachEngineeringProposal(task, proposal, { actor: owner });
  task.state = "awaiting_approval";
  task = recordEngineeringApproval(task, {
    approvedBy: owner, taskHash: task.proposalHash, expiresAt: now + 60_000
  });
  task = consumeEngineeringApproval(task, { approvedBy: owner, taskHash: task.proposalHash, now });
  task.state = "executing";
  task.result = { executionClaim: { id: "pipeline-test-claim", leaseExpiresAt: now + 60_000 } };
  return task;
}

function adapter() {
  return {
    resolveRef: async () => ({ sha: baseSha, treeSha }),
    readFile: async () => ({ sha: blobSha, content }),
    createTree: async () => ({ sha: "3".repeat(40) }),
    createCommit: async () => ({ sha: "4".repeat(40) }),
    createBranch: async () => ({ branch: "evo/task-pipeline-123456" })
  };
}
function successfulRun(commitSha) {
  return {
    id: 54321, name: "ASTRION quality checks", workflow_id: 455643523,\n    path: ".github/workflows/quality.yml", repository: { full_name: "Astrion-AGI/astrion-core" }, event: "pull_request",
    status: "completed", conclusion: "success", head_sha: commitSha
  };
}
function successfulJobs() {
  return REQUIRED_ASTRION_CI_JOBS.map((name, i) => ({
    id: i + 1, name, status: "completed", conclusion: "success"
  }));
}

test("moves exact approved code through execution and CI to owner review", async () => {
  const started = await beginApprovedEngineeringExecution({
    task: taskWithApproval(), approvedBy: owner, baseCommitSha: baseSha, baseTreeSha: treeSha,
    adapter: adapter(), now
  });
  assert.equal(started.task.state, "testing");
  assert.equal(started.task.result.commitSha, "4".repeat(40));
  const completed = finalizeEngineeringTaskWithCiEvidence({
    task: started.task, run: successfulRun("4".repeat(40)), jobs: successfulJobs()
  });
  assert.equal(completed.task.state, "ready_for_review");
  assert.equal(completed.readyForOwnerReview, true);
  assert.equal(completed.task.result.ci.requiredJobCount, 9);
  assert.equal(completed.pullRequestCreated, false);
  assert.equal(completed.merged, false);
});

test("fetches GitHub CI evidence and finalizes only the exact task commit", async () => {
  const started = await beginApprovedEngineeringExecution({
    task: taskWithApproval(), approvedBy: owner, baseCommitSha: baseSha, baseTreeSha: treeSha,
    adapter: adapter(), now
  });
  let requested;
  const completed = await finalizeEngineeringTaskFromGitHub({
    task: started.task,
    runId: 777,
    ciReader: {
      async fetchEvidence(args) {
        requested = args;
        return { run: successfulRun("4".repeat(40)), jobs: successfulJobs() };
      }
    }
  });
  assert.deepEqual(requested, { repository: "Astrion-AGI/astrion-core", runId: 777 });
  assert.equal(completed.task.state, "ready_for_review");
});

test("discovers the latest quality run for the exact execution commit", async () => {
  const started = await beginApprovedEngineeringExecution({
    task: taskWithApproval(), approvedBy: owner, baseCommitSha: baseSha, baseTreeSha: treeSha,
    adapter: adapter(), now
  });
  let selectedSha;
  const completed = await finalizeEngineeringTaskFromGitHub({
    task: started.task,
    ciReader: {
      async findLatestQualityRun(args) {
        selectedSha = args.commitSha;
        return { runId: 888, status: "completed", conclusion: "success" };
      },
      async fetchEvidence(args) {
        assert.equal(args.runId, 888);
        return { run: successfulRun("4".repeat(40)), jobs: successfulJobs() };
      }
    }
  });
  assert.equal(selectedSha, "4".repeat(40));
  assert.equal(completed.task.state, "ready_for_review");
});

test("marks an exact-commit workflow that is still running as safely retryable", async () => {
  const started = await beginApprovedEngineeringExecution({
    task: taskWithApproval(), approvedBy: owner, baseCommitSha: baseSha, baseTreeSha: treeSha,
    adapter: adapter(), now
  });
  await assert.rejects(finalizeEngineeringTaskFromGitHub({
    task: started.task,
    ciReader: {
      async findLatestQualityRun() { return { runId: 999, status: "in_progress", conclusion: null }; },
      async fetchEvidence() { throw new Error("fetchEvidence must not run before CI completes"); }
    }
  }), error => error.code === "ASTRION_CI_PENDING" && error.statusCode === 503);
});

test("does not finalize on CI evidence from another commit", async () => {
  const started = await beginApprovedEngineeringExecution({
    task: taskWithApproval(), approvedBy: owner, baseCommitSha: baseSha, baseTreeSha: treeSha,
    adapter: adapter(), now
  });
  assert.throws(() => finalizeEngineeringTaskWithCiEvidence({
    task: started.task, run: successfulRun("5".repeat(40)), jobs: successfulJobs()
  }), /different commit/);
  assert.equal(started.task.state, "testing");
});

test("does not finalize with pending or incomplete CI", async () => {
  const started = await beginApprovedEngineeringExecution({
    task: taskWithApproval(), approvedBy: owner, baseCommitSha: baseSha, baseTreeSha: treeSha,
    adapter: adapter(), now
  });
  assert.throws(() => finalizeEngineeringTaskWithCiEvidence({
    task: started.task, run: { ...successfulRun("4".repeat(40)), conclusion: null, status: "in_progress" },
    jobs: successfulJobs()
  }), /not completed successfully/);
  assert.throws(() => finalizeEngineeringTaskWithCiEvidence({
    task: started.task, run: successfulRun("4".repeat(40)), jobs: successfulJobs().slice(1)
  }), /missing required jobs/);
});

test("refuses CI finalization from an unrelated task state", () => {
  const task = taskWithApproval();
  assert.throws(() => finalizeEngineeringTaskWithCiEvidence({
    task, run: successfulRun("4".repeat(40)), jobs: successfulJobs()
  }), /testing state/);
});
