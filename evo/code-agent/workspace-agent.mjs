import { createHash } from "node:crypto";
import { execFile as execFileCallback } from "node:child_process";
import { promisify } from "node:util";
import { cp, mkdir, readFile, rename, stat, lstat, writeFile, readdir, rm } from "node:fs/promises";
import path from "node:path";
import os from "node:os";
import { validateCodeTask, validateCodeBranch, CODE_AGENT_LIMITS } from "./write-policy.mjs";
import { runUntrustedTestsInSandbox } from "./test-sandbox.mjs";

const execFile = promisify(execFileCallback);
const ROOT = path.resolve(process.env.ASTRION_WORKSPACE_ROOT || path.join(path.dirname(new URL(import.meta.url).pathname), "../.."));
const WORKSPACES = path.join(os.tmpdir(), "astrion-evo-workspaces");
const consumedApprovals = new Set();
const MAX_OUTPUT = 120_000;
const TASK_ID = /^[a-z0-9][a-z0-9-]{7,63}$/;

async function git(cwd, args, timeout = 15_000) {
  const result = await execFile("git", args, { cwd, timeout, maxBuffer: MAX_OUTPUT, encoding: "utf8", windowsHide: true });
  return String(result.stdout || "").trim();
}

function taskDirectory(taskId) {
  if (typeof taskId !== "string" || !TASK_ID.test(taskId)) throw new Error("A valid workspace task ID is required.");
  const directory = path.resolve(WORKSPACES, taskId);
  if (!directory.startsWith(WORKSPACES + path.sep)) throw new Error("Workspace task path is invalid.");
  return directory;
}

function taskDigest(task) {
  return createHash("sha256").update(JSON.stringify(task)).digest("hex");
}

function blobSha(content) {
  const body = Buffer.from(content, "utf8");
  return createHash("sha1").update(Buffer.concat([Buffer.from("blob " + body.length + "\0"), body])).digest("hex");
}

function safeRelativePath(value) {
  if (typeof value !== "string" || !value || value.length > 300 || value.startsWith("/") || value.includes("\\") ||
      value.split("/").some(part => !part || part === "." || part === "..")) throw new Error("Workspace file path is unsafe.");
  const allowed = /^(?:agents|evo|product|research|prototype|games)\/[A-Za-z0-9._/-]+$/;
  const blocked = /(?:^|\/)(?:\.git|\.github|\.devcontainer|node_modules|dist|build|coverage|\.env(?:\.|$)|secrets?)(?:\/|$)/i;
  if (!allowed.test(value) || blocked.test(value) || ["package.json","package-lock.json","pnpm-lock.yaml","yarn.lock"].includes(path.basename(value))) throw new Error("Workspace path is outside the coding allowlist.");
  const ext = path.extname(value);
  if (!new Set([".js",".mjs",".cjs",".ts",".tsx",".jsx",".json",".md",".html",".css",".yml",".yaml",".gd",".tscn",".tres",".gdshader"]).has(ext)) {
    throw new Error("Workspace file type is not allowed.");
  }
  return value;
}

async function assertNoSymlinkPath(root, relative, allowMissingLeaf = false) {
  const segments = relative.split("/");
  let cursor = root;
  for (let i = 0; i < segments.length; i++) {
    cursor = path.join(cursor, segments[i]);
    try {
      const info = await lstat(cursor);
      if (info.isSymbolicLink()) throw new Error("Workspace symlinks are not allowed.");
      if (i < segments.length - 1 && !info.isDirectory()) throw new Error("Workspace parent path is not a directory.");
    } catch (error) {
      if (error.code === "ENOENT" && (allowMissingLeaf || i < segments.length - 1)) continue;
      throw error;
    }
  }
}

async function workspaceInfo(directory) {
  const branch = await git(directory, ["branch", "--show-current"]);
  const headSha = await git(directory, ["rev-parse", "HEAD"]);
  const status = await git(directory, ["status", "--short"]);
  const diff = await git(directory, ["diff", "--stat"]);
  return { branch, headSha, clean: status.length === 0, status: status.slice(0, 12_000), diffStat: diff.slice(0, 12_000) };
}

export async function getWorkspaceStatus(taskId) {
  const directory = taskId ? taskDirectory(taskId) : ROOT;
  const info = await workspaceInfo(directory);
  return {
    repositoryRoot: ROOT,
    workspace: taskId ? "isolated-task-worktree" : "existing-codespace",
    taskId: taskId || null,
    branch: info.branch,
    headSha: info.headSha,
    clean: info.clean,
    status: info.status,
    diffStat: info.diffStat,
    existingWorkspacePreserved: true
  };
}

export async function readWorkspaceFile({ taskId, filePath }) {
  const directory = taskId ? taskDirectory(taskId) : ROOT;
  const relative = safeRelativePath(filePath);
  await assertNoSymlinkPath(directory, relative);
  const target = path.resolve(directory, relative);
  if (!target.startsWith(directory + path.sep)) throw new Error("Workspace path escaped its root.");
  const info = await stat(target);
  if (!info.isFile() || info.size > CODE_AGENT_LIMITS.maxFileBytes) throw new Error("Workspace file is not a supported file or exceeds 200 KB.");
  const content = await readFile(target, "utf8");
  return { path: relative, sizeBytes: info.size, sha: blobSha(content), content };
}

function applyExactReplacement(file, current) {
  if (typeof current !== "string" || typeof file.search !== "string" || typeof file.replace !== "string" ||
      !/^[a-f0-9]{40}$/.test(file.resultSha || "")) {
    throw new Error("An exact replacement requires current file content and a pre-reviewed result SHA.");
  }
  const firstMatch = current.indexOf(file.search);
  if (firstMatch < 0 || current.indexOf(file.search, firstMatch + 1) >= 0) throw new Error("Exact replacement must match once in the current file.");
  const updated = current.replace(file.search, file.replace);
  if (blobSha(updated) !== file.resultSha) throw new Error("Exact replacement result does not match its reviewed result SHA.");
  return updated;
}

export async function createWorkspaceTask({ taskId, task, approval, requestedBy }) {
  const validated = validateCodeTask(task);
  const totalBytes = validated.files.reduce((sum, file) => sum + Buffer.byteLength(file.content ?? (file.search + file.replace), "utf8"), 0);
  if (totalBytes > CODE_AGENT_LIMITS.maxTaskBytes) throw new Error("Task exceeds the 1 MB aggregate content limit.");
  const branch = validateCodeBranch(approval?.branch);
  const digest = taskDigest(validated);
  if (!approval || approval.taskId !== taskId || approval.taskHash !== digest ||
      typeof approval.approvedBy !== "string" || !/^[0-9a-f-]{36}$/i.test(approval.approvedBy) || approval.approvedBy !== requestedBy ||
      typeof approval.baseSha !== "string" || !/^[a-f0-9]{40}$/i.test(approval.baseSha) ||
      typeof approval.expiresAt !== "number" || approval.expiresAt <= Date.now() ||
      typeof approval.nonce !== "string" || !/^[a-f0-9]{32}$/.test(approval.nonce)) {
    throw new Error("A valid, unexpired human approval bound to this exact task, branch and content is required.");
  }
  if (consumedApprovals.has(approval.nonce)) throw new Error("This approval has already been consumed.");
  const directory = taskDirectory(taskId);
  await mkdir(WORKSPACES, { recursive: true, mode: 0o700 });
  try { await lstat(directory); throw new Error("A workspace already exists for this task ID."); }
  catch (error) { if (error.code !== "ENOENT") throw error; }

  const repoRoot = await git(ROOT, ["rev-parse", "--show-toplevel"]);
  if (path.resolve(repoRoot) !== ROOT) throw new Error("Configured workspace root is not the Git repository root.");
  // The reviewed proposal may target a Racing branch different from the active
  // Codespace branch. Fetch only the exact reviewed commit from the verified
  // ASTRION origin when it is not already present; never change the active branch.
  const origin = await git(ROOT, ["remote", "get-url", "origin"]);
  const safeOrigin = /^https:\/\/github\.com\/Astrion-AGI\/astrion-core(?:\.git)?$/i.test(origin) ||
    /^git@github\.com:Astrion-AGI\/astrion-core\.git$/i.test(origin);
  if (!safeOrigin) throw new Error("Workspace origin is not the allowlisted ASTRION repository.");
  try {
    await git(ROOT, ["cat-file", "-e", approval.baseSha + "^{commit}"]);
  } catch {
    await git(ROOT, ["fetch", "--no-tags", "origin", approval.baseSha], 60_000);
    await git(ROOT, ["cat-file", "-e", approval.baseSha + "^{commit}"]);
  }
  await git(ROOT, ["worktree", "add", "--detach", directory, approval.baseSha], 30_000);
  try {
    await git(directory, ["switch", "-c", branch], 15_000);
    for (const file of validated.files) {
      const relative = safeRelativePath(file.path);
      await assertNoSymlinkPath(directory, relative, file.operation === "create");
      const target = path.resolve(directory, relative);
      if (!target.startsWith(directory + path.sep)) throw new Error("Workspace path escaped its root.");
      let currentSha = null;
      let current = null;
      try {
        current = await readFile(target, "utf8");
        currentSha = blobSha(current);
      } catch (error) { if (error.code !== "ENOENT") throw error; }
      if (file.operation === "create" && currentSha !== null) throw new Error("Create refused because the file already exists: " + relative);
      if (["update", "replace"].includes(file.operation) && currentSha !== file.expectedSha) throw new Error("Update refused because the file changed since review: " + relative);
      const content = file.operation === "replace" ? applyExactReplacement(file, current) : file.content;
      await mkdir(path.dirname(target), { recursive: true, mode: 0o700 });
      const temp = target + ".evo-" + approval.nonce + ".tmp";
      await writeFile(temp, content, { encoding: "utf8", flag: "wx", mode: 0o600 });
      await rename(temp, target);
    }
    consumedApprovals.add(approval.nonce);
    const info = await workspaceInfo(directory);
    return {
      taskId, objective: validated.objective, branch, workspacePath: directory,
      taskHash: digest, baseSha: approval.baseSha, changedFiles: validated.files.map(file => file.path),
      totalBytes, status: info.status, diffStat: info.diffStat,
      existingWorkspacePreserved: true, commitCreated: false,
      message: "Approved changes were written to an isolated Git worktree. The original Codespace files were not modified."
    };
  } catch (error) {
    await git(ROOT, ["worktree", "remove", "--force", directory]).catch(() => {});
    throw error;
  }
}

async function prepareBrowserAgentDependencies(directory) {
  const source = path.join(ROOT, "evo", "browser-agent", "node_modules");
  const destination = path.join(directory, "node_modules");
  const manifest = JSON.parse(await readFile(path.join(ROOT, "evo", "browser-agent", "package.json"), "utf8"));
  const requiredPackages = ["ipaddr.js", "playwright"];

  async function verifyPackages(nodeModulesPath) {
    for (const name of requiredPackages) {
      const packageDirectory = path.join(nodeModulesPath, name);
      const packageInfo = await lstat(packageDirectory);
      if (packageInfo.isSymbolicLink() || !packageInfo.isDirectory()) {
        throw new Error("The existing " + name + " dependency is not a regular installed package.");
      }
      const installed = JSON.parse(await readFile(path.join(packageDirectory, "package.json"), "utf8"));
      if (installed.version !== manifest.dependencies?.[name]) {
        throw new Error("The installed " + name + " version does not match the pinned browser-agent manifest.");
      }
    }
  }

  const sourceInfo = await lstat(source);
  if (sourceInfo.isSymbolicLink() || !sourceInfo.isDirectory()) {
    throw new Error("The original Codespace browser-agent dependencies are unavailable or unsafe.");
  }
  await verifyPackages(source);

  try {
    const destinationInfo = await lstat(destination);
    if (destinationInfo.isSymbolicLink() || !destinationInfo.isDirectory()) {
      throw new Error("The isolated task dependency destination is unsafe.");
    }
    await verifyPackages(destination);
    return { source: "existing-codespace-dependencies", copied: false, packages: requiredPackages };
  } catch (error) {
    if (error.code !== "ENOENT") throw error;
  }

  await cp(source, destination, { recursive: true, force: false, errorOnExist: true });
  await verifyPackages(destination);
  return { source: "existing-codespace-dependencies", copied: true, packages: requiredPackages };
}

export async function runWorkspaceTests({ taskId, suite, signal }) {
  if (signal?.aborted) throw signal.reason instanceof Error ? signal.reason : new Error("Engineering task lease was lost.");
  const directory = taskDirectory(taskId);
  const suites = {
    "code-agent": { relative: "evo/code-agent", dependencies: false },
    "browser-agent": { relative: "evo/browser-agent", dependencies: true },
    product: { relative: "product", dependencies: false },
    prototype: { relative: "prototype", dependencies: false }
  };
  const selected = suites[suite];
  if (!selected) throw new Error("Only fixed code-agent, browser-agent, product and prototype test suites are allowed.");
  const testDirectory = path.join(directory, selected.relative);
  const entries = await readdir(testDirectory, { withFileTypes: true });
  const files = entries.filter(entry => entry.isFile() && entry.name.endsWith(".test.mjs"))
    .map(entry => path.join(selected.relative, entry.name)).sort();
  if (!files.length) throw new Error("No approved test files were found for this suite.");
  const startedAt = Date.now();
  let dependencySetup = null;
  try {
    if (selected.dependencies) {
      dependencySetup = await prepareBrowserAgentDependencies(directory);
    }
    const result = await runUntrustedTestsInSandbox({
      sourceDirectory: directory,
      taskId,
      testFiles: files,
      nodePath: process.execPath,
      timeoutMs: suite === "browser-agent" ? 180_000 : 60_000,
      signal
    });
    if (signal?.aborted) throw signal.reason instanceof Error ? signal.reason : new Error("Engineering task lease was lost.");
    return {
      taskId, suite, passed: result.passed, durationMs: Date.now() - startedAt, dependencySetup,
      exitCode: result.exitCode, timedOut: result.timedOut,
      sandboxed: result.sandboxed, testIdentity: result.identity, network: result.network,
      output: (result.stdout + result.stderr + (result.error ? "\n" + result.error : "")).slice(-MAX_OUTPUT)
    };
  } catch (error) {
    if (signal?.aborted) throw signal.reason instanceof Error ? signal.reason : error;
    return { taskId, suite, passed: false, durationMs: Date.now() - startedAt, dependencySetup,
      exitCode: Number.isInteger(error.code) ? error.code : null,
      timedOut: error.killed || error.signal === "SIGTERM", sandboxed: false, testIdentity: null, network: null,
      output: String((error.stdout || "") + (error.stderr || "") + "\n" + (error.message || "")).slice(-MAX_OUTPUT) };
  }
}


export async function removeWorkspaceTask({ taskId }) {
  const directory = taskDirectory(taskId);
  let info;
  try { info = await lstat(directory); }
  catch (error) {
    if (error.code === "ENOENT") return { removed: false, taskId };
    throw error;
  }
  if (info.isSymbolicLink() || !info.isDirectory()) throw new Error("Refusing to remove an unsafe E.V.O. workspace path.");
  const branch = await git(directory, ["branch", "--show-current"]);
  if (branch && !/^evo\/task-[a-z0-9][a-z0-9-]{0,47}$/.test(branch)) {
    throw new Error("Refusing to remove a worktree outside the E.V.O. task-branch namespace.");
  }
  await git(ROOT, ["worktree", "remove", "--force", directory], 30_000);
  await git(ROOT, ["worktree", "prune"]);
  if (branch) await git(ROOT, ["branch", "-D", branch]);
  await rm(directory, { recursive: true, force: true });
  return { removed: true, taskId, branch: branch || null };
}


export async function removeWorkspaceTask({ taskId }) {
  const directory = taskDirectory(taskId);
  let info;
  try { info = await lstat(directory); }
  catch (error) {
    if (error.code === "ENOENT") return { removed: false, taskId };
    throw error;
  }
  if (info.isSymbolicLink() || !info.isDirectory()) throw new Error("Refusing to remove an unsafe E.V.O. workspace path.");
  const branch = await git(directory, ["branch", "--show-current"]);
  if (!branch || !/^evo\\/task-[a-z0-9][a-z0-9-]{0,47}$/.test(branch)) {
    throw new Error("Refusing to remove a worktree outside the E.V.O. task-branch namespace.");
  }
  await git(ROOT, ["worktree", "remove", "--force", directory], 30_000);
  await git(ROOT, ["worktree", "prune"]);
  await git(ROOT, ["branch", "-D", branch]);
  await rm(directory, { recursive: true, force: true });
  return { removed: true, taskId, branch };
}

export async function applyWorkspaceTaskChanges({ taskId, task, approval, requestedBy }) {
  const validated = validateCodeTask(task);
  const branch = validateCodeBranch(approval?.branch);
  const digest = taskDigest(validated);
  if (!approval || approval.existingTask !== true || approval.taskId !== taskId ||
      approval.taskHash !== digest || typeof approval.approvedBy !== "string" ||
      !/^[0-9a-f-]{36}$/i.test(approval.approvedBy) || approval.approvedBy !== requestedBy ||
      typeof approval.baseSha !== "string" || !/^[a-f0-9]{40}$/i.test(approval.baseSha) ||
      typeof approval.expiresAt !== "number" || approval.expiresAt <= Date.now() ||
      typeof approval.nonce !== "string" || !/^[a-f0-9]{32}$/.test(approval.nonce)) {
    throw new Error("A valid owner approval for this exact isolated-worktree update is required.");
  }
  if (consumedApprovals.has(approval.nonce)) throw new Error("This approval has already been consumed.");
  const directory = taskDirectory(taskId);
  const info = await workspaceInfo(directory);
  if (info.branch !== branch || info.headSha !== approval.baseSha) {
    throw new Error("The isolated worktree changed since review. Inspect it again and approve a fresh proposal.");
  }

  const staged = [];
  const originals = [];
  try {
    for (const file of validated.files) {
    const relative = safeRelativePath(file.path);
    await assertNoSymlinkPath(directory, relative, file.operation === "create");
    const target = path.resolve(directory, relative);
    if (!target.startsWith(directory + path.sep)) throw new Error("Workspace file path escaped its task worktree.");
    let current = null;
    try { current = await readFile(target, "utf8"); }
    catch (error) { if (error.code !== "ENOENT") throw error; }
    const currentSha = current === null ? null : blobSha(current);
    if (file.operation === "create" && currentSha !== null) throw new Error("Create refused because the file already exists: " + relative);
    if (["update", "replace"].includes(file.operation) && currentSha !== file.expectedSha) throw new Error("Update refused because the file changed since review: " + relative);
    const content = file.operation === "replace" ? applyExactReplacement(file, current) : file.content;
    originals.push({ target, content: current });
    await mkdir(path.dirname(target), { recursive: true, mode: 0o700 });
    const temp = target + ".evo-" + approval.nonce + ".tmp";
    await writeFile(temp, content, { encoding: "utf8", flag: "wx", mode: 0o600 });
    staged.push({ target, temp, content });
    }
  } catch (error) {
    for (const item of staged) await unlink(item.temp).catch(() => {});
    throw error;
  }

  const committed = [];
  try {
    for (let i = 0; i < staged.length; i++) {
      await rename(staged[i].temp, staged[i].target);
      committed.push(i);
    }
  } catch (error) {
    for (const i of committed.reverse()) {
      const original = originals[i];
      if (original.content === null) await unlink(original.target).catch(() => {});
      else await writeFile(original.target, original.content, { encoding: "utf8", mode: 0o600 }).catch(() => {});
    }
    for (const item of staged) await unlink(item.temp).catch(() => {});
    throw error;
  }
  consumedApprovals.add(approval.nonce);
  const after = await workspaceInfo(directory);
  return {
    taskId, objective: validated.objective, branch, workspacePath: directory,
    taskHash: digest, baseSha: approval.baseSha, changedFiles: validated.files.map(file => file.path),
    diffStat: after.diffStat, status: after.status, existingWorkspacePreserved: true,
    commitCreated: false, updatedExistingTask: true,
    message: "Approved repair changes were applied only to the existing isolated task worktree."
  };
}
