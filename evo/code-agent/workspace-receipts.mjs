import { createHash, randomBytes } from "node:crypto";
import { mkdir, readFile, rename, open, lstat } from "node:fs/promises";
import { execFile as execFileCallback } from "node:child_process";
import { promisify } from "node:util";
import path from "node:path";

const execFile = promisify(execFileCallback);
const TASK_ID = /^[a-z0-9][a-z0-9-]{7,47}$/;
const NONCE = /^[a-f0-9]{32}$/;
const SHA = /^[a-f0-9]{40}$/;
const HASH = /^[a-f0-9]{64}$/;

function sha256(value) {
  return createHash("sha256").update(value).digest("hex");
}

function validateReceipt(receipt) {
  if (!receipt || receipt.schemaVersion !== 1 ||
      typeof receipt.taskId !== "string" || !TASK_ID.test(receipt.taskId) ||
      typeof receipt.nonce !== "string" || !NONCE.test(receipt.nonce) ||
      typeof receipt.approvedBy !== "string" || !/^[0-9a-f-]{36}$/i.test(receipt.approvedBy) ||
      typeof receipt.taskHash !== "string" || !HASH.test(receipt.taskHash) ||
      typeof receipt.baseSha !== "string" || !SHA.test(receipt.baseSha) ||
      typeof receipt.branch !== "string" || receipt.branch !== "evo/task-" + receipt.taskId ||
      !["prepared", "applying", "applied", "failed"].includes(receipt.state) ||
      !Number.isFinite(receipt.createdAt) || !Number.isFinite(receipt.updatedAt) ||
      !Array.isArray(receipt.files) || receipt.files.length < 1 || receipt.files.length > 100) {
    throw new Error("Workspace receipt is malformed or not bound to a valid approved task.");
  }
  for (const file of receipt.files) {
    if (!file || typeof file.path !== "string" || !/^(?:agents|evo|product|research|prototype)\/[A-Za-z0-9._/-]+$/.test(file.path) ||
        file.path.split("/").some(part => !part || part === "." || part === "..") ||
        /(?:^|\/)(?:\.git|\.github|\.devcontainer|node_modules|dist|build|coverage|\.env(?:\.|$)|secrets?)(?:\/|$)/i.test(file.path) ||
        typeof file.afterSha256 !== "string" || !HASH.test(file.afterSha256) ||
        !(file.beforeSha256 === null || (typeof file.beforeSha256 === "string" && HASH.test(file.beforeSha256)))) {
      throw new Error("Workspace receipt contains an invalid file digest.");
    }
  }
  return receipt;
}

async function gitDir(root) {
  const { stdout } = await execFile("git", ["rev-parse", "--git-dir"], { cwd: root, encoding: "utf8" });
  const value = String(stdout).trim();
  if (!value) throw new Error("Cannot resolve the repository Git metadata directory.");
  return path.resolve(root, value);
}

async function receiptPath(root, taskId, nonce) {
  if (!TASK_ID.test(taskId || "") || !NONCE.test(nonce || "")) throw new Error("Workspace receipt identity is invalid.");
  const directory = path.join(await gitDir(root), "astrion-evo-receipts");
  return { directory, file: path.join(directory, taskId + "-" + nonce + ".json") };
}

export async function writeWorkspaceReceipt(root, receipt) {
  validateReceipt(receipt);
  const { directory, file } = await receiptPath(root, receipt.taskId, receipt.nonce);
  await mkdir(directory, { recursive: true, mode: 0o700 });
  try {
    const existing = await lstat(file);
    if (existing.isSymbolicLink() || !existing.isFile()) throw new Error("Workspace receipt target is not a regular file.");
  } catch (error) {
    if (error.code !== "ENOENT") throw error;
  }
  const temp = file + "." + randomBytes(8).toString("hex") + ".tmp";
  const handle = await open(temp, "wx", 0o600);
  try {
    await handle.writeFile(JSON.stringify(receipt) + "\n", "utf8");
    await handle.sync();
  } finally {
    await handle.close();
  }
  await rename(temp, file);
  const directoryHandle = await open(directory, "r");
  try { await directoryHandle.sync(); } finally { await directoryHandle.close(); }
  return { file, digest: sha256(JSON.stringify(receipt)) };
}

export async function updateWorkspaceReceiptState(root, taskId, nonce, state) {
  if (!["prepared", "applying", "applied", "failed"].includes(state)) throw new Error("Workspace receipt state is invalid.");
  const receipt = await readWorkspaceReceipt(root, taskId, nonce);
  receipt.state = state;
  receipt.updatedAt = Date.now();
  await writeWorkspaceReceipt(root, receipt);
  return receipt;
}

export async function readWorkspaceReceipt(root, taskId, nonce) {
  const { file } = await receiptPath(root, taskId, nonce);
  const parsed = JSON.parse(await readFile(file, "utf8"));
  return validateReceipt(parsed);
}

export async function reconcileWorkspaceReceipt({ root, worktree, receipt }) {
  validateReceipt(receipt);
  const { stdout: branchOutput } = await execFile("git", ["branch", "--show-current"], { cwd: worktree, encoding: "utf8" });
  const { stdout: headOutput } = await execFile("git", ["rev-parse", "HEAD"], { cwd: worktree, encoding: "utf8" });
  const branch = String(branchOutput).trim();
  const headSha = String(headOutput).trim();
  if (branch !== receipt.branch || headSha !== receipt.baseSha) {
    return { outcome: "conflict", taskId: receipt.taskId, nonce: receipt.nonce, branch, headSha };
  }
  let applied = 0;
  let unchanged = 0;
  for (const file of receipt.files) {
    const target = path.resolve(worktree, file.path);
    if (!target.startsWith(path.resolve(worktree) + path.sep)) return { outcome: "conflict", taskId: receipt.taskId, nonce: receipt.nonce };
    let current;
    try { current = await readFile(target); }
    catch (error) {
      if (error.code !== "ENOENT") throw error;
      current = null;
    }
    const digest = current === null ? null : sha256(current);
    if (digest === file.afterSha256) applied++;
    else if (digest === file.beforeSha256) unchanged++;
    else return { outcome: "conflict", taskId: receipt.taskId, nonce: receipt.nonce, reason: "file_digest_mismatch", path: file.path };
  }
  if (applied === receipt.files.length) return { outcome: "applied", taskId: receipt.taskId, nonce: receipt.nonce, verifiedFiles: applied, branch, headSha };
  if (unchanged === receipt.files.length) return { outcome: "not_applied", taskId: receipt.taskId, nonce: receipt.nonce, verifiedFiles: unchanged, branch, headSha };
  return { outcome: "partial", taskId: receipt.taskId, nonce: receipt.nonce, appliedFiles: applied, unchangedFiles: unchanged, branch, headSha };
}
