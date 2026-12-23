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
const { createWorkspaceTask, getWorkspaceStatus, readWorkspaceFile } = await import("./workspace-agent.mjs");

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

test.after(async () => { await rm(temp, { recursive: true, force: true }); });\n\ntest("creates an isolated worktree and preserves existing dirty Codespace files", async () => {
  await initRepo();
  const dirtyFile = path.join(repo, "evo", "code-agent", "user-change.mjs");
  await writeFile(dirtyFile, "export const userChange = true;\n");
  const before = await getWorkspaceStatus();
  assert.equal(before.clean, false);
  const taskId = "task-workspace-001";
  const task = { objective: "Add a small generated helper", files: [
    { path: "evo/code-agent/generated.mjs", operation: "create", content: "export const generated = 42;\n" }
  ] };
  const normalized = { objective: task.objective, files: task.files };
  const approval = {
    taskId,
    branch: "evo/task-workspace-001",
    taskHash: createHash("sha256").update(JSON.stringify(normalized)).digest("hex"),
    approvedBy: "test-owner",
    expiresAt: Date.now() + 60_000,
    nonce: randomBytes(16).toString("hex")
  };
  const result = await createWorkspaceTask({ taskId, task, approval, requestedBy: approval.approvedBy });
  assert.equal(result.existingWorkspacePreserved, true);
  assert.equal(result.commitCreated, false);
  assert.equal(result.branch, approval.branch);
  assert.equal(await readFile(dirtyFile, "utf8"), "export const userChange = true;\n");
  const created = await readWorkspaceFile({ taskId, filePath: "evo/code-agent/generated.mjs" });
  assert.match(created.content, /generated = 42/);
  await assert.rejects(() => createWorkspaceTask({ taskId, task, approval }), /already exists|already been consumed/i);
  await execFile("git", ["worktree", "remove", "--force", result.workspacePath], { cwd: repo });
  await git(["branch", "-D", approval.branch]);

});

test("rejects stale approvals and task content hashes", async () => {
  const taskId = "task-workspace-002";
  const task = { objective: "Do not write", files: [
    { path: "evo/code-agent/never.mjs", operation: "create", content: "export {};\n" }
  ] };
  const approval = { taskId, branch: "evo/task-workspace-002", taskHash: "0".repeat(64),
    approvedBy: "test-owner", expiresAt: Date.now() + 60_000, nonce: randomBytes(16).toString("hex") };
  await assert.rejects(() => createWorkspaceTask({ taskId, task, approval }), /human approval/i);
});

test("reads only allowlisted files and rejects traversal", async () => {
  await assert.rejects(() => readWorkspaceFile({ filePath: "../.env" }));
});
