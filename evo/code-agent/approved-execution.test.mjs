import test from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { createEngineeringTask, attachEngineeringPlan, attachEngineeringProposal, recordEngineeringApproval, consumeEngineeringApproval } from "./engineering-orchestrator.mjs";
import { applyApprovedEngineeringProposal, APPROVED_EXECUTION_POLICY } from "./approved-execution.mjs";

const now = Date.now();
const owner = "astrion-owner";
const baseSha = "1".repeat(40);
const treeSha = "2".repeat(40);
const fileContent = "export const value = 1;\n";
const fileSha = createHash("sha1").update("blob " + Buffer.byteLength(fileContent, "utf8") + "\0").update(fileContent, "utf8").digest("hex");
const proposal = {
  objective: "Update the safe example.",
  files: [{ path: "evo/example.mjs", operation: "update", expectedSha: fileSha, content: "export const value = 2;\n" }]
};

function approvedTask({ expiresAt = now + 60_000, ownerId = owner } = {}) {
  let task = createEngineeringTask({
    taskId: "task-12345678",
    objective: proposal.objective,
    requestedBy: ownerId,
    repository: "Astrion-AGI/astrion-core",
    baseRef: "main"
  });
  task.state = "planning";
  task = attachEngineeringPlan(task, [
    { id: "inspect", kind: "inspect", description: "Inspect." },
    { id: "implement", kind: "code_generate", description: "Propose." },
    { id: "test", kind: "test", description: "Test." },
    { id: "review", kind: "review", description: "Review." }
  ], { actor: owner });
  task = attachEngineeringProposal(task, proposal, { actor: owner });
  task.state = "awaiting_approval";
  task = recordEngineeringApproval(task, {
    approvedBy: owner, taskHash: task.proposalHash, expiresAt
  });
  task = consumeEngineeringApproval(task, { approvedBy: owner, taskHash: task.proposalHash, now });
  task.state = "executing";
  task.result = {
    ...(task.result || {}),
    executionClaim: { id: "test-execution-claim", leaseExpiresAt: now + 60_000 }
  };
  return task;
}

function mockAdapter(overrides = {}) {
  const calls = [];
  return {
    calls,
    resolveRef: async () => ({ sha: baseSha, treeSha }),
    readFile: async () => ({ content: fileContent, sha: fileSha }),
    createTree: async (_repo, elements, baseTree) => {
      calls.push(["tree", elements, baseTree]);
      return { sha: "3".repeat(40) };
    },
    createCommit: async (_repo, _message, tree, parent) => {
      calls.push(["commit", tree, parent]);
      return { sha: "4".repeat(40) };
    },
    createBranch: async (_repo, branch, sha) => {
      calls.push(["branch", branch, sha]);
      return { branch };
    },
    ...overrides
  };
}

test("applies exact approved proposal as one atomic commit on a task branch", async () => {
  const adapter = mockAdapter();
  const result = await applyApprovedEngineeringProposal({
    task: approvedTask(), approvedBy: owner, baseCommitSha: baseSha, baseTreeSha: treeSha, adapter, now
  });
  assert.equal(result.branch, "evo/task-task-12345678");
  assert.equal(result.commitSha, "4".repeat(40));
  assert.equal(result.approvalConsumed, true);
  assert.equal(result.testsExecuted, false);
  assert.equal(result.pullRequestCreated, false);
  assert.deepEqual(adapter.calls.map(call => call[0]), ["tree", "commit", "branch"]);
  assert.equal(result.task.state, "executing");
});

test("recovers an already-created task branch after an ambiguous create-ref failure", async () => {
  const existingCommit = "5".repeat(40);
  const expectedTree = "3".repeat(40);
  const adapter = mockAdapter({
    resolveRef: async (_repository, ref) => ref === "main"
      ? { sha: baseSha, treeSha }
      : { sha: existingCommit, treeSha: expectedTree, parentShas: [baseSha] },
    createBranch: async () => { throw Object.assign(new Error("request timed out after GitHub created the ref"), { status: 500 }); }
  });
  const result = await applyApprovedEngineeringProposal({
    task: approvedTask(), approvedBy: owner, baseCommitSha: baseSha, baseTreeSha: treeSha, adapter, now
  });
  assert.equal(result.branch, "evo/task-task-12345678");
  assert.equal(result.commitSha, existingCommit);
  assert.equal(result.treeSha, expectedTree);
  assert.equal(result.approvalConsumed, true);
});

test("refuses to adopt a same-tree task branch with an unexpected parent commit", async () => {
  const adapter = mockAdapter({
    resolveRef: async (_repository, ref) => ref === "main"
      ? { sha: baseSha, treeSha }
      : { sha: "5".repeat(40), treeSha: "3".repeat(40), parentShas: ["6".repeat(40)] },
    createBranch: async () => { throw Object.assign(new Error("reference already exists"), { status: 422 }); }
  });
  await assert.rejects(applyApprovedEngineeringProposal({
    task: approvedTask(), approvedBy: owner,
    baseCommitSha: baseSha, baseTreeSha: treeSha, adapter, now
  }), /reference already exists/);
});

test("refuses to adopt an existing task branch whose tree differs from the approved proposal", async () => {
  const adapter = mockAdapter({
    resolveRef: async (_repository, ref) => ref === "main"
      ? { sha: baseSha, treeSha }
      : { sha: "5".repeat(40), treeSha: "6".repeat(40) },
    createBranch: async () => { throw Object.assign(new Error("reference already exists"), { status: 422 }); }
  });
  await assert.rejects(applyApprovedEngineeringProposal({
    task: approvedTask(), approvedBy: owner, baseCommitSha: baseSha, baseTreeSha: treeSha, adapter, now
  }), /reference already exists/);
});

test("derives a bounded deterministic task branch for long task IDs", async () => {
  const task = approvedTask();
  task.taskId = "x".repeat(60);
  const adapter = mockAdapter();
  const result = await applyApprovedEngineeringProposal({
    task, approvedBy: owner, baseCommitSha: baseSha, baseTreeSha: treeSha, adapter, now
  });
  assert.match(result.branch, /^evo\/task-x{39}-[a-f0-9]{8}$/);
  assert.ok(result.branch.length <= 57);
});

test("rejects wrong owner and unapproved proposal before adapter writes", async () => {
  const adapter = mockAdapter();
  await assert.rejects(applyApprovedEngineeringProposal({
    task: approvedTask(), approvedBy: "someone-else",
    baseCommitSha: baseSha, baseTreeSha: treeSha, adapter, now
  }), /Only the requesting owner/);
  assert.equal(adapter.calls.length, 0);
});

test("rejects stale base ref before reading or writing files", async () => {
  const adapter = mockAdapter({ resolveRef: async () => ({ sha: "5".repeat(40), treeSha }) });
  await assert.rejects(applyApprovedEngineeringProposal({
    task: approvedTask(), approvedBy: owner,
    baseCommitSha: baseSha, baseTreeSha: treeSha, adapter, now
  }), /base ref changed/);
  assert.equal(adapter.calls.length, 0);
});

test("pins preflight reads to the exact resolved base commit instead of the moving branch ref", async () => {
  let inspectedRef = null;
  const adapter = mockAdapter({
    readFile: async (_repository, ref) => {
      inspectedRef = ref;
      return { content: fileContent, sha: fileSha };
    }
  });
  await applyApprovedEngineeringProposal({
    task: approvedTask(), approvedBy: owner,
    baseCommitSha: baseSha, baseTreeSha: treeSha, adapter, now
  });
  assert.equal(inspectedRef, baseSha);
  assert.notEqual(inspectedRef, "main");
});

test("rejects changed update blob before any Git object or branch is written", async () => {
  const adapter = mockAdapter({ readFile: async () => ({ content: "changed", sha: "6".repeat(40) }) });
  await assert.rejects(applyApprovedEngineeringProposal({
    task: approvedTask(), approvedBy: owner,
    baseCommitSha: baseSha, baseTreeSha: treeSha, adapter, now
  }), /changed since inspection/);
  assert.equal(adapter.calls.length, 0);
});

test("rejects create collisions before any Git object or branch is written", async () => {
  const task = approvedTask();
  task.proposal = { objective: proposal.objective, files: [
    { path: "evo/new-file.mjs", operation: "create", content: "export const x = 1;" }
  ] };
  task.proposalHash = createHash("sha256").update(JSON.stringify(task.proposal)).digest("hex");
  task.approvals[0].taskHash = task.proposalHash;
  const adapter = mockAdapter({ readFile: async () => ({ content: "already here", sha: "7".repeat(40) }) });
  await assert.rejects(applyApprovedEngineeringProposal({
    task, approvedBy: owner, baseCommitSha: baseSha, baseTreeSha: treeSha, adapter, now
  }), /already exists/);
  assert.equal(adapter.calls.length, 0);
});

test("rejects expired approvals and policy forbids command execution", async () => {
  const task = approvedTask();
  task.approvals[0].expiresAt = now - 1;
  const adapter = mockAdapter();
  await assert.rejects(applyApprovedEngineeringProposal({
    task, approvedBy: owner, baseCommitSha: baseSha, baseTreeSha: treeSha, adapter, now
  }), /already be consumed before execution/);
  assert.equal(APPROVED_EXECUTION_POLICY.mayRunCommands, false);
  assert.equal(APPROVED_EXECUTION_POLICY.mayMerge, false);
});

test("rejects altered proposal content even when approval hash is unchanged", async () => {
  const task = approvedTask();
  task.proposal.files[0].content = "unapproved change";
  const adapter = mockAdapter();
  await assert.rejects(applyApprovedEngineeringProposal({
    task, approvedBy: owner, baseCommitSha: baseSha, baseTreeSha: treeSha, adapter, now
  }), /proposal hash does not match/);
  assert.equal(adapter.calls.length, 0);
});

test("revalidates the durable execution claim immediately before every GitHub write", async () => {
  const events = [];
  const adapter = mockAdapter({
    createTree: async (_repo, _elements, baseTree) => {
      events.push("tree");
      return { sha: "3".repeat(40) };
    },
    createCommit: async (_repo, _message, tree, parent) => {
      events.push("commit");
      return { sha: "4".repeat(40) };
    },
    createBranch: async (_repo, branch, sha) => {
      events.push("branch");
      return { branch, sha };
    }
  });
  const result = await applyApprovedEngineeringProposal({
    task: approvedTask(),
    approvedBy: owner,
    baseCommitSha: baseSha,
    baseTreeSha: treeSha,
    adapter,
    now,
    assertExecutionClaim: async () => { events.push("claim"); }
  });
  assert.deepEqual(events, ["claim", "tree", "claim", "commit", "claim", "branch"]);
  assert.equal(result.writesPerformed, true);
});

test("stops before commit creation when the execution claim expires after tree creation", async () => {
  let claimChecks = 0;
  const adapter = mockAdapter();
  await assert.rejects(applyApprovedEngineeringProposal({
    task: approvedTask(),
    approvedBy: owner,
    baseCommitSha: baseSha,
    baseTreeSha: treeSha,
    adapter,
    now,
    assertExecutionClaim: async () => {
      claimChecks += 1;
      if (claimChecks === 2) throw new Error("execution claim expired");
    }
  }), /execution claim expired/);
  assert.equal(claimChecks, 2);
  assert.deepEqual(adapter.calls.map(call => call[0]), ["tree"]);
});
