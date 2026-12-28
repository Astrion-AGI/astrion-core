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

function blobSha(content) {
  const body = Buffer.from(content, "utf8");
  return createHash("sha1").update(Buffer.concat([Buffer.from("blob " + body.length + "\0"), body])).digest("hex");
}

async function git(args) {
  return execFile("git", args, { cwd: repo, encoding: "utf8" });
}
async function initRepo() {
  await mkdir(path.join(repo, "evo", "code-agent"), { recursive: true });
  await git(["init", "-b", "main"]);
  await git(["config", "user.email", "evo-test@example.invalid"]);
  await git(["config", "user.name", "EVO Test"]);
  await writeFile(path.join(repo, "evo", "code-agent", "base.mjs"), "export const base = true;\n");
  await mkdir(path.join(repo, "games", "astrion-racing", "scripts"), { recursive: true });
  await writeFile(path.join(repo, "games", "astrion-racing", "scripts", "main.gd"), "extends Node3D\nvar steering_sign := 1.0\n");
  await git(["add", "."]);
  await git(["commit", "-m", "test baseline"]);
  await git(["remote", "add", "origin", "https://github.com/Astrion-AGI/astrion-core.git"]);
}

test.after(async () => { await rm(temp, { recursive: true, force: true }); });

test("creates an isolated worktree and preserves existing dirty Codespace files", async () => {
  await initRepo();
  const reviewedBaseSha = (await git(["rev-parse", "HEAD"])).stdout.trim();
  await writeFile(path.join(repo, "evo", "code-agent", "base.mjs"), "export const base = false;\\n");
  await git(["add", "."]);
  await git(["commit", "-m", "advance active Codespace branch"]);
  const dirtyFile = path.join(repo, "evo", "code-agent", "user-change.mjs");
  await writeFile(dirtyFile, "export const userChange = true;\n");
  const before = await getWorkspaceStatus();
  assert.equal(before.clean, false);
  assert.match(before.headSha, /^[a-f0-9]{40}$/);
  const taskId = "task-workspace-001";
  const task = { objective: "Add a small generated helper and Godot source file", files: [
    { path: "evo/code-agent/generated.mjs", operation: "create", content: "export const generated = 42;\n" },
    { path: "games/astrion-racing/scripts/lab/generated_test.gd", operation: "create", content: "extends Node\nvar generated_value := 42\n" },
    { path: "games/astrion-racing/scripts/main.gd", operation: "replace", expectedSha: blobSha("extends Node3D\nvar steering_sign := 1.0\n"), search: "var steering_sign := 1.0", replace: "var steering_sign := 0.9", resultSha: blobSha("extends Node3D\nvar steering_sign := 0.9\n") }
  ] };
  const normalized = { objective: task.objective, files: task.files };
  const ownerId = "00000000-0000-4000-8000-000000000001";
  const approval = {
    taskId,
    branch: "evo/task-workspace-001",
    baseSha: reviewedBaseSha,
    taskHash: createHash("sha256").update(JSON.stringify(normalized)).digest("hex"),
    approvedBy: ownerId,
    expiresAt: Date.now() + 60_000,
    nonce: randomBytes(16).toString("hex")
  };
  const result = await createWorkspaceTask({ taskId, task, approval, requestedBy: ownerId });
  assert.equal(result.existingWorkspacePreserved, true);
  assert.equal(result.commitCreated, false);
  assert.equal(result.branch, approval.branch);
  assert.equal(result.baseSha, reviewedBaseSha);
  assert.notEqual(result.baseSha, before.headSha, "the reviewed Racing base may differ from the active Codespace HEAD");
  assert.equal(await readFile(dirtyFile, "utf8"), "export const userChange = true;\n");
  const created = await readWorkspaceFile({ taskId, filePath: "evo/code-agent/generated.mjs" });
  assert.match(created.content, /generated = 42/);
  const godotCreated = await readWorkspaceFile({ taskId, filePath: "games/astrion-racing/scripts/lab/generated_test.gd" });
  assert.match(godotCreated.content, /generated_value := 42/);
  const patched = await readWorkspaceFile({ taskId, filePath: "games/astrion-racing/scripts/main.gd" });
  assert.match(patched.content, /steering_sign := 0.9/);
  const repairTask = { objective: "Repair generated helper and Godot tuning", files: [
    { path: "evo/code-agent/generated.mjs", operation: "update", content: "export const generated = 43;\n", expectedSha: created.sha },
    { path: "games/astrion-racing/scripts/lab/generated_test.gd", operation: "replace",
      expectedSha: godotCreated.sha, search: "generated_value := 42", replace: "generated_value := 43",
      resultSha: blobSha("extends Node\nvar generated_value := 43\n") }
  ] };
  const repairApproval = {
    taskId, branch: approval.branch, baseSha: result.baseSha,
    taskHash: createHash("sha256").update(JSON.stringify(repairTask)).digest("hex"),
    approvedBy: ownerId, expiresAt: Date.now() + 60_000,
    nonce: randomBytes(16).toString("hex"), existingTask: true
  };
  const repaired = await applyWorkspaceTaskChanges({ taskId, task: repairTask, approval: repairApproval, requestedBy: ownerId });
  assert.equal(repaired.updatedExistingTask, true);
  assert.match((await readWorkspaceFile({ taskId, filePath: "evo/code-agent/generated.mjs" })).content, /generated = 43/);
  assert.match((await readWorkspaceFile({ taskId, filePath: "games/astrion-racing/scripts/lab/generated_test.gd" })).content, /generated_value := 43/);
  const currentPatchFile = await readWorkspaceFile({ taskId, filePath: "games/astrion-racing/scripts/lab/generated_test.gd" });
  const badPatchTask = { objective: "Reject an incorrect deterministic patch hash", files: [{
    path: "games/astrion-racing/scripts/lab/generated_test.gd", operation: "replace",
    expectedSha: currentPatchFile.sha, search: "generated_value := 43", replace: "generated_value := 44",
    resultSha: "0".repeat(40)
  }] };
  const badPatchApproval = {
    taskId, branch: approval.branch, baseSha: result.baseSha,
    taskHash: createHash("sha256").update(JSON.stringify(badPatchTask)).digest("hex"),
    approvedBy: ownerId, expiresAt: Date.now() + 60_000,
    nonce: randomBytes(16).toString("hex"), existingTask: true
  };
  await assert.rejects(() => applyWorkspaceTaskChanges({ taskId, task: badPatchTask, approval: badPatchApproval, requestedBy: ownerId }), /reviewed result SHA/);
  assert.match((await readWorkspaceFile({ taskId, filePath: "games/astrion-racing/scripts/lab/generated_test.gd" })).content, /generated_value := 43/);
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
