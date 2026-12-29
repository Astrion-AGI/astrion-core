import test from "node:test";
import assert from "node:assert/strict";
import {
  reviewDmpTaskCompletion, verifyDmpGuardianReceipt, DMP_GUARDIAN_POLICY
} from "./dmp-guardian.mjs";

function auditFixture({ valid = true } = {}) {
  const hashes = new Set();
  const records = new Map();
  let count = 0;
  return {
    async append(event) {
      count++;
      const recordHash = String(count).padStart(64, "0");
      hashes.add(recordHash);
      records.set(recordHash, { schemaVersion: 1, sprintId: event.sprintId, event });
      return { event, recordHash };
    },
    async verify() { return { valid, count, head: String(count).padStart(64, "0") }; },
    async hasRecordHash(hash) { return hashes.has(hash); },
    async getRecordByHash(hash, sprint) {
      const record = records.get(hash);
      return record?.sprintId === sprint ? structuredClone(record) : null;
    }
  };
}
const task = {
  taskId: "founder-task-guardian-01",
  track: "founder_delivery",
  agentRole: "FORGE",
  objective: "Complete a deterministic engineering task."
};
const sprintId = "dmp-guardian-sprint-001";
const evidence = { tests: [{ name: "unit tests", status: "passed" }, { name: "security tests", status: "passed" }] };

test("GUARDIAN issues a task-bound receipt only after passed tests and durable audit append", async () => {
  const receipt = await reviewDmpTaskCompletion({ task, evidence, auditStore: auditFixture(), sprintId });
  const verified = await verifyDmpGuardianReceipt(receipt, { task, evidence });
  assert.equal(verified.verified, true);
  assert.equal(verified.authority, "none");
});

test("GUARDIAN fails closed when audit storage is absent, invalid or missing the receipt", async () => {
  await assert.rejects(() => reviewDmpTaskCompletion({ task, evidence }), /audit persistence/);
  await assert.rejects(() => reviewDmpTaskCompletion({ task, evidence, auditStore: auditFixture({ valid: false }), sprintId }), /audit chain/);
  const audit = auditFixture();
  audit.hasRecordHash = async () => false;
  await assert.rejects(() => reviewDmpTaskCompletion({ task, evidence, auditStore: audit, sprintId }), /does not contain/);
});

test("GUARDIAN rejects failed, missing and malformed test evidence", async () => {
  const auditStore = auditFixture();
  await assert.rejects(() => reviewDmpTaskCompletion({ task, evidence: { tests: [] }, auditStore, sprintId }), /test evidence/);
  await assert.rejects(() => reviewDmpTaskCompletion({ task, evidence: { tests: [{ name: "unit", status: "failed" }] }, auditStore, sprintId }), /every named acceptance test passed/);
});

test("GUARDIAN rejects forged receipts and receipts reused for another task or evidence", async () => {
  const auditStore = auditFixture();
  const receipt = await reviewDmpTaskCompletion({ task, evidence, auditStore, sprintId });
  await assert.rejects(() => verifyDmpGuardianReceipt({ ...receipt }, { task, evidence }), /fabricated|durable audit lookup/);
  const recoveredReceipt = await verifyDmpGuardianReceipt(structuredClone(receipt), { task, evidence, auditStore });
  assert.equal(recoveredReceipt.verified, true, "a serialized receipt must be revalidated from the durable audit chain after restart");
  await assert.rejects(() => verifyDmpGuardianReceipt(receipt, { task: { ...task, objective: "different objective" }, evidence }), /mismatched/);
  await assert.rejects(() => verifyDmpGuardianReceipt(receipt, { task, evidence: { tests: [{ name: "different", status: "passed" }] } }), /mismatched/);
});

test("GUARDIAN rechecks the audit chain at completion time", async () => {
  let valid = true;
  const auditStore = auditFixture();
  auditStore.verify = async () => ({ valid, count: 1 });
  const receipt = await reviewDmpTaskCompletion({ task, evidence, auditStore, sprintId });
  valid = false;
  await assert.rejects(() => verifyDmpGuardianReceipt(receipt, { task, evidence }), /no longer present/);
});

test("DMP GUARDIAN never grants execution or owner approval authority", () => {
  assert.equal(DMP_GUARDIAN_POLICY.providerOutputHasNoAuthority, true);
  assert.equal(DMP_GUARDIAN_POLICY.ownerApprovalStillRequiredForPrivilegedActions, true);
});
