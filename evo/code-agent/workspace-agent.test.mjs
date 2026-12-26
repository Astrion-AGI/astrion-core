import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, mkdir, readFile, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { execFile as execFileCallback } from "node:child_process";
import { promisify } from "node:util";
import { createHash, randomBytes } from "node:crypto";

const execFile = promisify(execFileCallback);
const temp = await mkdtemp(path.join(os.tmpdir(), "astrion-evo-workspace-test-"));
const repo = path.join(temp, "repo");
process.env.ASTRION_WORKSPACE_ROOT = repo;
const { createWorkspaceTask, applyWorkspaceTaskChanges, getWorkspaceStatus, readWorkspaceFile } = await import("./workspace-agent.mjs");

async function git(args) {
  return execFile("git", args, { cwd: repo, encoding: "utf8" });
}
async function initRepo() {
  await mkdir(path.join(repo, "evo", "code-agent"), { recursive: true });
  await git(["init", "-b", "main"]);
  await git(["config", "user.email", "evo-test@example.invalid"]);
  await git(["config", "user.name", "EVO Test"]);
  await writeFile(path.join(repo, "evo", "code-agent", "base.mjs"), "export const base = true;\n");
  await git(["add", "."]);
  await git(["commit", "-m", "test baseline"]);
}

test.after(async () => { await rm(temp, { recursive: true, force: true }); });

test("creates an isolated worktree and preserves existing dirty Codespace files", async () => {
  await initRepo();
  const dirtyFile = path.join(repo, "evo", "code-agent", "user-change.mjs");
  await writeFile(dirtyFile, "export const userChange = true;\n");
  const before = await getWorkspaceStatus();
  assert.equal(before.clean, false);
  assert.match(before.headSha, /^[a-f0-9]{40}$/);
  const taskId = "task-workspace-001";
  const task = { objective: "Add a small generated helper", files: [
    { path: "evo/code-agent/generated.mjs", operation: "create", content: "export const generated = 42;\n" }
  ] };
  const normalized = { objective: task.objective, files: task.files };
  const ownerId = "00000000-0000-4000-8000-000000000001";
  const approval = {
    taskId,
    branch: "evo/task-workspace-001",
    baseSha: before.headSha,
    taskHash: createHash("sha256").update(JSON.stringify(normalized)).digest("hex"),
    approvedBy: ownerId,
    expiresAt: Date.now() + 60_000,
    nonce: randomBytes(16).toString("hex")
  };
  const result = await createWorkspaceTask({ taskId, task, approval, requestedBy: ownerId });
  assert.equal(result.existingWorkspacePreserved, true);
  assert.equal(result.commitCreated, false);
  assert.equal(result.branch, approval.branch);
  assert.equal(result.baseSha, before.headSha);
  assert.equal(await readFile(dirtyFile, "utf8"), "export const userChange = true;\n");
  const created = await readWorkspaceFile({ taskId, filePath: "evo/code-agent/generated.mjs" });
  assert.match(created.content, /generated = 42/);
  const repairTask = { objective: "Repair generated helper", files: [
    { path: "evo/code-agent/generated.mjs", operation: "update", content: "export const generated = 43;\\n", expectedSha: created.sha }
  ] };
  const repairApproval = {
    taskId, branch: approval.branch, baseSha: result.baseSha,
    taskHash: createHash("sha256").update(JSON.stringify(repairTask)).digest("hex"),
    approvedBy: ownerId, expiresAt: Date.now() + 60_000,
    nonce: randomBytes(16).toString("hex"), existingTask: true
  };
  const repaired = await applyWorkspaceTaskChanges({ taskId, task: repairTask, approval: repairApproval, requestedBy: ownerId });
  assert.equal(repaired.updatedExistingTask, true);
  const repairedFile = await readWorkspaceFile({ taskId, filePath: "evo/code-agent/generated.mjs" });
  assert.match(repairedFile.content, /generated = 43/);
  const rollbackTask = { objective: "Verify atomic repair staging cleanup", files: [
    { path: "evo/code-agent/generated.mjs", operation: "update", content: "export const generated = 44;\n", expectedSha: repairedFile.sha },
    { path: "evo/code-agent/base.mjs/child.mjs", operation: "create", content: "export const invalid = true;\n" }
  ] };
  const rollbackApproval = {
    taskId, branch: approval.branch, baseSha: result.baseSha,
    taskHash: createHash("sha256").update(JSON.stringify(rollbackTask)).digest("hex"),
    approvedBy: ownerId, expiresAt: Date.now() + 60_000,
    nonce: randomBytes(16).toString("hex"), existingTask: true
  };
  await assert.rejects(() => applyWorkspaceTaskChanges({
    taskId, task: rollbackTask, approval: rollbackApproval, requestedBy: ownerId
  }), /Workspace parent path is not a directory/);
  assert.match((await readWorkspaceFile({ taskId, filePath: "evo/code-agent/generated.mjs" })).content, /generated = 43/);
  await assert.rejects(() => createWorkspaceTask({ taskId, task, approval, requestedBy: ownerId }), /already exists|already been consumed/i);
  await execFile("git", ["worktree", "remove", "--force", result.workspacePath], { cwd: repo });
  await git(["branch", "-D", approval.branch]);
});

test("rejects stale approvals and task content hashes", async () => {
  const taskId = "task-workspace-002";
  const task = { objective: "Do not write", files: [
    { path: "evo/code-agent/never.mjs", operation: "create", content: "export {};\n" }
  ] };
  const approval = { taskId, branch: "evo/task-workspace-002", taskHash: "0".repeat(64),
    approvedBy: "00000000-0000-4000-8000-000000000001", expiresAt: Date.now() + 60_000,
    baseSha: "a".repeat(40), nonce: randomBytes(16).toString("hex") };
  await assert.rejects(() => createWorkspaceTask({ taskId, task, approval, requestedBy: approval.approvedBy }), /human approval/i);
});

test("reads only allowlisted files and rejects traversal", async () => {
  await assert.rejects(() => readWorkspaceFile({ filePath: "../.env" }));
});
