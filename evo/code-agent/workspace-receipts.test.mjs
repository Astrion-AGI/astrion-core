import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { execFile as execFileCallback } from "node:child_process";
import { promisify } from "node:util";
import { createHash } from "node:crypto";
import os from "node:os";
import path from "node:path";
import { writeWorkspaceReceipt, readWorkspaceReceipt, updateWorkspaceReceiptState, reconcileWorkspaceReceipt } from "./workspace-receipts.mjs";

const execFile = promisify(execFileCallback);
const hash = value => createHash("sha256").update(value).digest("hex");
const temp = await mkdtemp(path.join(os.tmpdir(), "astrion-evo-receipt-test-"));
const root = path.join(temp, "repo");
const worktree = path.join(temp, "worktree");
const owner = "31111111-1111-4111-8111-111111111111";
const receipt = {
  schemaVersion: 1, taskId: "task-receipt-001", nonce: "a".repeat(32), approvedBy: owner,
  taskHash: "b".repeat(64), baseSha: "", branch: "evo/task-task-receipt-001", state: "prepared", createdAt: Date.now(), updatedAt: Date.now(),
  files: [{ path: "evo/sample.mjs", beforeSha256: null, afterSha256: hash("export const ok = true;\n") }]
};

async function init() {
  await mkdir(path.join(root, "evo"), { recursive: true });
  await execFile("git", ["init", "-b", "main"], { cwd: root });
  await execFile("git", ["config", "user.email", "receipt-test@example.invalid"], { cwd: root });
  await execFile("git", ["config", "user.name", "Receipt Test"], { cwd: root });
  await writeFile(path.join(root, "evo", "base.mjs"), "export {};\n");
  await execFile("git", ["add", "."], { cwd: root });
  await execFile("git", ["commit", "-m", "receipt test base"], { cwd: root });
  const { stdout } = await execFile("git", ["rev-parse", "HEAD"], { cwd: root });
  receipt.baseSha = stdout.trim();
  await execFile("git", ["worktree", "add", "-b", receipt.branch, worktree, receipt.baseSha], { cwd: root });
}

await init();
test.after(async () => { await rm(temp, { recursive: true, force: true }); });

test("persists owner/task/nonce-bound receipts in Git metadata and verifies completed writes", async () => {
  await writeWorkspaceReceipt(root, receipt);
  const loaded = await readWorkspaceReceipt(root, receipt.taskId, receipt.nonce);
  assert.equal(loaded.taskHash, receipt.taskHash);
  const applying = await updateWorkspaceReceiptState(root, receipt.taskId, receipt.nonce, "applying");
  assert.equal(applying.state, "applying");
  await mkdir(path.join(worktree, "evo"), { recursive: true });
  await writeFile(path.join(worktree, "evo", "sample.mjs"), "export const ok = true;\n");
  const result = await reconcileWorkspaceReceipt({ root, worktree, receipt: loaded });
  assert.equal(result.outcome, "applied");
  assert.equal(result.verifiedFiles, 1);
});

test("distinguishes untouched and partially applied worktrees without changing them", async () => {
  const untouched = { ...receipt, taskId: "task-receipt-001", branch: "evo/task-task-receipt-001", nonce: "c".repeat(32),
    files: [{ path: "evo/untouched.mjs", beforeSha256: null, afterSha256: hash("new") }] };
  await writeWorkspaceReceipt(root, untouched);
  const notApplied = await reconcileWorkspaceReceipt({ root, worktree, receipt: untouched });
  assert.equal(notApplied.outcome, "not_applied");
  const partial = { ...receipt, taskId: "task-receipt-001", branch: receipt.branch, nonce: "d".repeat(32),
    files: [
      { path: "evo/sample.mjs", beforeSha256: hash("old"), afterSha256: hash("new") },
      { path: "evo/missing.mjs", beforeSha256: null, afterSha256: hash("created") }
    ] };
  await writeFile(path.join(worktree, "evo", "sample.mjs"), "new");
  const result = await reconcileWorkspaceReceipt({ root, worktree, receipt: partial });
  assert.equal(result.outcome, "partial");
  assert.equal(result.appliedFiles, 1);
  assert.equal(await readFile(path.join(worktree, "evo", "sample.mjs"), "utf8"), "new");
});

test("rejects malformed receipt identities and arbitrary paths", async () => {
  await assert.rejects(() => writeWorkspaceReceipt(root, { ...receipt, nonce: "bad" }), /malformed|identity/i);
  await assert.rejects(() => writeWorkspaceReceipt(root, { ...receipt, files: [{ path: "../secret", beforeSha256: null, afterSha256: hash("x") }] }), /invalid file digest/i);
});


test("binds receipts to the persisted owner, consumed approval and one-time execution grant", async () => {
  const { validateWorkspaceReceiptBinding } = await import("./workspace-receipts.mjs");
  const grantExpiry = Date.now() + 60_000;
  const consumedAt = new Date().toISOString();
  const boundReceipt = {
    ...receipt,
    createdAt: Date.now(),
    updatedAt: Date.now()
  };
  const taskRecord = {
    task_id: boundReceipt.taskId,
    requested_by: owner,
    revision: 4,
    snapshot: {
      taskId: boundReceipt.taskId,
      requestedBy: owner,
      state: "executing",
      proposalHash: boundReceipt.taskHash,
      executionBaseSha: boundReceipt.baseSha,
      executionBranch: boundReceipt.branch,
      executionGrant: {
        taskId: boundReceipt.taskId,
        approvedBy: owner,
        nonce: boundReceipt.nonce,
        taskHash: boundReceipt.taskHash,
        baseSha: boundReceipt.baseSha,
        branch: boundReceipt.branch,
        expiresAt: grantExpiry,
        consumedAt: consumedAt
      },
      approvals: [{
        scope: "exact-code-task",
        approvedBy: owner,
        taskHash: boundReceipt.taskHash,
        consumed: true,
        expiresAt: grantExpiry,
        consumedAt: consumedAt
      }]
    }
  };
  assert.equal(validateWorkspaceReceiptBinding({ receipt: boundReceipt, taskRecord }).valid, true);
  assert.throws(() => validateWorkspaceReceiptBinding({
    receipt: boundReceipt,
    taskRecord: { ...taskRecord, snapshot: { ...taskRecord.snapshot,
      approvals: [{ ...taskRecord.snapshot.approvals[0], consumedAt: "2026-12-24T00:00:00.000Z" }]
    } }
  }), /consumed owner approval/i);
  assert.throws(() => validateWorkspaceReceiptBinding({
    receipt: boundReceipt, taskRecord: { ...taskRecord, requested_by: "41111111-1111-4111-8111-111111111111" }
  }), /owner-owned task/i);
  assert.throws(() => validateWorkspaceReceiptBinding({
    receipt: { ...boundReceipt, nonce: "f".repeat(32) }, taskRecord
  }), /execution grant/i);
  assert.throws(() => validateWorkspaceReceiptBinding({
    receipt: boundReceipt,
    taskRecord: { ...taskRecord, snapshot: { ...taskRecord.snapshot, approvals: [] } }
  }), /consumed owner approval/i);
  assert.throws(() => validateWorkspaceReceiptBinding({
    receipt: boundReceipt,
    taskRecord: { ...taskRecord, snapshot: { ...taskRecord.snapshot, proposalHash: "c".repeat(64) } }
  }), /execution grant/i);
});
