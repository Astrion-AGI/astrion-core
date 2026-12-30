import { parsePublicHttpsUrl } from "../browser-agent/remote-policy.mjs";
import { verifyEvidenceRecord } from "../browser-agent/data-factory.mjs";
import { createHash } from "node:crypto";

const ID = /^[a-z0-9][a-z0-9-]{7,63}$/;
const HASH = /^[a-f0-9]{64}$/;
const ROLES = new Set(["observer", "analyst", "builder", "reviewer"]);

function required(value, label, max = 500) {
  if (typeof value !== "string" || !value.trim() || value.length > max) throw new Error(label + " is invalid.");
  return value.trim();
}
function uniqueIds(values, label, max = 12) {
  if (!Array.isArray(values) || values.length < 1 || values.length > max ||
      values.some(value => typeof value !== "string" || !ID.test(value)) || new Set(values).size !== values.length) {
    throw new Error(label + " must contain bounded unique stable IDs.");
  }
  return [...values];
}
function digest(value) {
  return createHash("sha256").update(JSON.stringify(value), "utf8").digest("hex");
}
function verifyKnowledgeSourceRecord(source) {
  if (!source || typeof source !== "object" || !HASH.test(source.recordSha256 || "") ||
      typeof source.content !== "string" || !source.content.trim() ||
      !HASH.test(source.contentSha256 || "")) return false;
  const contentHash = createHash("sha256").update(source.content, "utf8").digest("hex");
  if (contentHash !== source.contentSha256) return false;
  const { recordSha256, ...payload } = source;
  return digest(payload) === recordSha256;
}
function verifyLinkedSource(source) {
  if (source?.recordId) return verifyEvidenceRecord(source);
  return verifyKnowledgeSourceRecord(source);
}

export function createKnowledgeSourceRecord({
  sourceId, uri, title, content, capturedAt = new Date().toISOString(),
  capturedBy, license = "unknown", evidenceType = "public_web"
} = {}) {
  if (!ID.test(sourceId || "")) throw new Error("Knowledge source requires a stable ID.");
  let url;
  try { url = parsePublicHttpsUrl(uri); } catch {
    throw new Error("Knowledge sources must use public HTTPS URLs without embedded credentials.");
  }
  const safeTitle = required(title, "Knowledge source title", 300);
  if (typeof content !== "string" || !content.trim() || content.length > 30_000) throw new Error("Knowledge source content is invalid or exceeds the bounded evidence limit.");
  const timestamp = new Date(capturedAt);
  if (!Number.isFinite(timestamp.getTime())) throw new Error("Knowledge source capture timestamp is invalid.");
  const normalizedContent = content.replace(/\r\n?/g, "\n").trim();
  const record = {
    schemaVersion: 1,
    sourceId,
    uri: url.toString(),
    title: safeTitle,
    content: normalizedContent,
    capturedAt: timestamp.toISOString(),
    capturedBy: required(capturedBy, "Knowledge source collector", 128),
    license: required(license, "Knowledge source license", 120),
    evidenceType: required(evidenceType, "Knowledge source evidence type", 40),
    contentSha256: createHash("sha256").update(normalizedContent, "utf8").digest("hex")
  };
  return Object.freeze({ ...record, recordSha256: digest(record) });
}

export function createKnowledgeSkillProposal({
  skillId, title, objective, role, steps, preconditions = [],
  verification, rollback, sourceIds, sources, createdBy,
  riskLevel = "low", createdAt = new Date().toISOString()
} = {}) {
  if (!ID.test(skillId || "")) throw new Error("KSE proposal requires a stable skill ID.");
  const safeTitle = required(title, "Skill title", 180);
  const safeObjective = required(objective, "Skill objective", 700);
  if (!ROLES.has(role)) throw new Error("KSE skill role is not registered.");
  if (!Array.isArray(steps) || steps.length < 1 || steps.length > 16 ||
      steps.some(step => typeof step !== "string" || !step.trim() || step.length > 500)) {
    throw new Error("KSE skill steps must contain 1–16 bounded instructions.");
  }
  if (!Array.isArray(preconditions) || preconditions.length > 12 ||
      preconditions.some(item => typeof item !== "string" || !item.trim() || item.length > 300)) {
    throw new Error("KSE skill preconditions are invalid.");
  }
  const safeVerification = required(verification, "Skill verification criteria", 700);
  const safeRollback = required(rollback, "Skill rollback guidance", 700);
  const linkedSources = uniqueIds(sourceIds, "KSE source references");
  if (!Array.isArray(sources) || linkedSources.some(id => !sources.some(source =>
      (source?.recordId ?? source?.sourceId) === id && verifyLinkedSource(source)))) {
    throw new Error("KSE proposal must cite existing integrity-checked knowledge sources.");
  }
  if (!["low", "medium", "high", "critical"].includes(riskLevel)) throw new Error("KSE risk level is invalid.");
  const timestamp = new Date(createdAt);
  if (!Number.isFinite(timestamp.getTime())) throw new Error("KSE proposal timestamp is invalid.");
  const proposal = {
    schemaVersion: 1,
    skillId,
    title: safeTitle,
    objective: safeObjective,
    role,
    steps: steps.map(step => step.trim()),
    preconditions: preconditions.map(item => item.trim()),
    verification: safeVerification,
    rollback: safeRollback,
    sourceIds: linkedSources,
    sourceEvidence: sources.filter(source => linkedSources.includes(source.recordId ?? source.sourceId)).map(source => ({
      sourceId: source.recordId ?? source.sourceId,
      uri: source.sourceUrl ?? source.uri,
      contentSha256: source.contentSha256,
      recordSha256: source.recordSha256
    })),
    createdBy: required(createdBy, "KSE proposal owner", 128),
    createdAt: timestamp.toISOString(),
    riskLevel,
    status: "proposed",
    executionAllowed: false
  };
  return Object.freeze({ ...proposal, proposalSha256: digest(proposal) });
}

export function reviewKnowledgeSkillProposal(proposal, {
  reviewerId, verdict, reviewedAt = new Date().toISOString(),
  expectedProposalSha256, guardianReceipt, verifyGuardianReceipt
} = {}) {
  if (!proposal || proposal.status !== "proposed" || proposal.executionAllowed !== false ||
      !HASH.test(proposal.proposalSha256 || "") || proposal.proposalSha256 !== expectedProposalSha256) {
    throw new Error("KSE review requires the unchanged, integrity-checked proposed skill.");
  }
  const reviewer = required(reviewerId, "KSE reviewer", 128);
  if (reviewer === proposal.createdBy) throw new Error("KSE review must be independent of the proposal author.");
  if (!["approve_for_owner_review", "reject"].includes(verdict)) throw new Error("KSE review verdict is invalid.");
  if (!guardianReceipt || typeof verifyGuardianReceipt !== "function" ||
      verifyGuardianReceipt(guardianReceipt, {
        proposalSha256: proposal.proposalSha256, reviewerId: reviewer, verdict
      }) !== true) {
    throw new Error("KSE requires a verified independent GUARDIAN receipt bound to this proposal and verdict.");
  }
  const timestamp = new Date(reviewedAt);
  if (!Number.isFinite(timestamp.getTime())) throw new Error("KSE review timestamp is invalid.");
  const review = {
    proposalSha256: proposal.proposalSha256,
    reviewerId: reviewer,
    verdict,
    guardianReceiptSha256: guardianReceipt.receiptSha256,
    reviewedAt: timestamp.toISOString(),
    status: verdict === "reject" ? "rejected" : "awaiting_owner_approval",
    executionAllowed: false
  };
  return Object.freeze({ ...review, reviewSha256: digest(review) });
}
