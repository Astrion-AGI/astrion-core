import { createHash } from "node:crypto";
import { evaluateAiProposal, AI_GUARDIAN_POLICY } from "./ai-security-guardian.mjs";

const issuedReceipts = new WeakMap();
const digest = value => createHash("sha256").update(JSON.stringify(value)).digest("hex");

function requireText(value, label, max = 1000) {
  if (typeof value !== "string" || !value.trim() || value.length > max) throw new Error("GUARDIAN requires a valid " + label + ".");
  return value.trim();
}
function validateEvidence(evidence) {
  if (!evidence || typeof evidence !== "object" || Array.isArray(evidence) ||
      !Array.isArray(evidence.tests) || evidence.tests.length < 1 || evidence.tests.length > 100) {
    throw new Error("GUARDIAN requires bounded, structured test evidence.");
  }
  for (const item of evidence.tests) {
    if (!item || typeof item !== "object" || item.status !== "passed" ||
        typeof item.name !== "string" || !item.name.trim() || item.name.length > 160) {
      throw new Error("GUARDIAN blocks completion unless every named acceptance test passed.");
    }
  }
  const serialized = JSON.stringify(evidence);
  if (Buffer.byteLength(serialized, "utf8") > 64_000) throw new Error("GUARDIAN evidence exceeds 64 KB.");
  return JSON.parse(serialized);
}

export async function reviewDmpTaskCompletion({ task, evidence, auditStore, sprintId } = {}) {
  if (!task || typeof task !== "object" || !/^[a-z0-9][a-z0-9-]{7,63}$/.test(task.taskId || "") ||
      !["founder_delivery", "agent_improvement"].includes(task.track)) {
    throw new Error("GUARDIAN requires a valid DMP task identity and track.");
  }
  if (!auditStore || typeof auditStore.append !== "function" ||
      typeof auditStore.verify !== "function" || typeof auditStore.hasRecordHash !== "function") {
    throw new Error("GUARDIAN audit persistence and record lookup are required; refusing completion.");
  }
  const sprint = requireText(sprintId ?? task.sprintId, "sprint ID", 64);
  if (!/^[a-z0-9][a-z0-9-]{7,63}$/.test(sprint)) throw new Error("GUARDIAN requires a valid DMP sprint ID.");
  const safeEvidence = validateEvidence(evidence);
  const subject = {
    sprintId: sprint,
    taskId: task.taskId,
    track: task.track,
    agentRole: requireText(task.agentRole, "agent role", 80),
    objective: requireText(task.objective, "task objective"),
    evidence: safeEvidence
  };
  const sourceHash = digest({ sprintId: sprint, task: { taskId: subject.taskId, track: subject.track, agentRole: subject.agentRole, objective: subject.objective } });
  const evidenceHash = digest(safeEvidence);
  const screened = evaluateAiProposal({
    provider: "astrion-guardian",
    action: "classify",
    source: "repository",
    content: JSON.stringify(subject)
  });
  if (screened.decision !== "allow_untrusted_data" || screened.authority !== "none" ||
      screened.mayApprove !== false || screened.mayExecuteTools !== false) {
    throw new Error("GUARDIAN blocked DMP completion evidence: " + screened.reason + ".");
  }
  const audit = await auditStore.append({
    kind: "dmp_task_completion_review",
    sprintId: sprint,
    taskId: task.taskId,
    track: task.track,
    sourceHash,
    evidenceHash,
    policyVersion: AI_GUARDIAN_POLICY.version,
    decision: screened.decision,
    reason: screened.reason,
    authority: "none"
  });
  const auditRecordHash = audit?.recordHash;
  if (typeof auditRecordHash !== "string" || !/^[a-f0-9]{64}$/.test(auditRecordHash)) {
    throw new Error("GUARDIAN did not receive a durable audit receipt; refusing completion.");
  }
  const chain = await auditStore.verify(sprint);
  if (!chain?.valid || !Number.isInteger(chain.count) || chain.count < 1 ||
      !(await auditStore.hasRecordHash(auditRecordHash, sprint))) {
    throw new Error("GUARDIAN audit chain is invalid or does not contain the completion receipt.");
  }
  const receipt = Object.freeze({
    schemaVersion: 1,
    sprintId: sprint,
    taskId: task.taskId,
    track: task.track,
    sourceHash,
    evidenceHash,
    policyVersion: AI_SECURITY_POLICY_VERSION,
    decision: screened.decision,
    auditRecordHash
  });
  issuedReceipts.set(receipt, { auditStore, sprintId: sprint, taskId: task.taskId, sourceHash, evidenceHash, auditRecordHash });
  return receipt;
}

const AI_SECURITY_POLICY_VERSION = AI_GUARDIAN_POLICY.version;

export async function verifyDmpGuardianReceipt(receipt, { task, evidence } = {}) {
  const issued = receipt && issuedReceipts.get(receipt);
  if (!issued || !task || !evidence) throw new Error("GUARDIAN rejected a missing or fabricated DMP completion receipt.");
  const safeEvidence = validateEvidence(evidence);
  const expectedSourceHash = digest({ sprintId: issued.sprintId, task: {
    taskId: task.taskId, track: task.track, agentRole: task.agentRole, objective: task.objective
  } });
  const expectedEvidenceHash = digest(safeEvidence);
  if (receipt.schemaVersion !== 1 || receipt.sprintId !== issued.sprintId || receipt.taskId !== task.taskId || receipt.track !== task.track ||
      receipt.sourceHash !== expectedSourceHash || receipt.evidenceHash !== expectedEvidenceHash ||
      receipt.policyVersion !== AI_GUARDIAN_POLICY.version || receipt.decision !== "allow_untrusted_data" ||
      receipt.auditRecordHash !== issued.auditRecordHash || issued.taskId !== task.taskId ||
      issued.sourceHash !== expectedSourceHash || issued.evidenceHash !== expectedEvidenceHash) {
    throw new Error("GUARDIAN rejected stale, mismatched or modified DMP completion evidence.");
  }
  const chain = await issued.auditStore.verify(issued.sprintId);
  if (!chain?.valid || !(await issued.auditStore.hasRecordHash(receipt.auditRecordHash, issued.sprintId))) {
    throw new Error("GUARDIAN audit receipt is no longer present in a valid audit chain.");
  }
  return Object.freeze({ verified: true, policyVersion: AI_GUARDIAN_POLICY.version, taskId: task.taskId, auditRecordHash: receipt.auditRecordHash, authority: "none" });
}

export const DMP_GUARDIAN_POLICY = Object.freeze({
  version: AI_GUARDIAN_POLICY.version,
  requiresPassedTests: true,
  requiresAppendOnlyAuditReceipt: true,
  requiresAuditChainVerification: true,
  failClosedWhenAuditUnavailable: true,
  providerOutputHasNoAuthority: true,
  ownerApprovalStillRequiredForPrivilegedActions: true
});
