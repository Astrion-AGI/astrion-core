import { isIP } from "node:net";
import { createHash } from "node:crypto";

const ID = /^[a-z0-9][a-z0-9-]{7,63}$/;
const HASH = /^[a-f0-9]{64}$/;
const ROLES = new Set(["observer", "analyst", "builder", "reviewer"]);

function parseKnowledgeHttpsUri(raw) {
  let url;
  try { url = new URL(raw); } catch { throw new Error("Knowledge source URI is invalid."); }
  if (url.protocol !== "https:" || url.username || url.password) throw new Error("Knowledge sources must use public HTTPS URLs without embedded credentials.");
  const host = url.hostname.toLowerCase().replace(/^\[|\]$/g, "").replace(/\.$/, "");
  if (!host || host === "localhost" || [".localhost", ".local", ".internal", ".test"].some(suffix => host.endsWith(suffix))) {
    throw new Error("Knowledge sources must use public HTTPS URLs without embedded credentials.");
  }
  const family = isIP(host);
  if (family === 4) {
    const octets = host.split(".").map(Number);
    const [a, b] = octets;
    if (a === 0 || a === 10 || a === 127 || (a === 169 && b === 254) ||
        (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) ||
        (a === 100 && b >= 64 && b <= 127) || a >= 224 ||
        (a === 192 && b === 0 && octets[2] === 0) || (a === 192 && b === 0 && octets[2] === 2) ||
        (a === 198 && (b === 18 || b === 19 || (b === 51 && octets[2] === 100)) ) ||
        (a === 203 && b === 0 && octets[2] === 113)) {
      throw new Error("Knowledge sources must use public HTTPS URLs without embedded credentials.");
    }
  } else if (family === 6) {
    const lower = host.toLowerCase();
    if (lower === "::" || lower === "::1" || lower.startsWith("fc") || lower.startsWith("fd") ||
        lower.startsWith("fe8") || lower.startsWith("fe9") || lower.startsWith("fea") ||
        lower.startsWith("feb") || lower.startsWith("ff") || lower.startsWith("2001:db8") ||
        lower.startsWith("::ffff:")) {
      throw new Error("Knowledge sources must use public HTTPS URLs without embedded credentials.");
    }
  }
  return url;
}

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
function canonicalJson(value) {
  if (Array.isArray(value)) return "[" + value.map(canonicalJson).join(",") + "]";
  if (value && typeof value === "object") {
    return "{" + Object.keys(value).sort().map(key => JSON.stringify(key) + ":" + canonicalJson(value[key])).join(",") + "}";
  }
  return JSON.stringify(value);
}
function digest(value) {
  return createHash("sha256").update(canonicalJson(value), "utf8").digest("hex");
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
function verifyDataFactoryEvidenceRecord(source) {
  if (!source || source.schemaVersion !== 1 || !ID.test(source.recordId || "") ||
      !HASH.test(source.contentSha256 || "") || !HASH.test(source.recordSha256 || "") ||
      typeof source.content !== "string" || !source.content.trim()) return false;
  if (createHash("sha256").update(source.content, "utf8").digest("hex") !== source.contentSha256) return false;
  const { recordSha256, ...payload } = source;
  return digest(payload) === recordSha256;
}
function verifyLinkedSource(source) {
  if (source?.recordId) return verifyDataFactoryEvidenceRecord(source);
  return verifyKnowledgeSourceRecord(source);
}

export function createKnowledgeSourceRecord({
  sourceId, uri, title, content, capturedAt = new Date().toISOString(),
  capturedBy, license = "unknown", evidenceType = "public_web"
} = {}) {
  if (!ID.test(sourceId || "")) throw new Error("Knowledge source requires a stable ID.");
  const url = parseKnowledgeHttpsUri(uri);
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

export function verifyKnowledgeSkillProposal(proposal) {
  if (!proposal || proposal.schemaVersion !== 1 || proposal.status !== "proposed" ||
      proposal.executionAllowed !== false || !HASH.test(proposal.proposalSha256 || "")) return false;
  const { proposalSha256, ...payload } = proposal;
  return digest(payload) === proposalSha256;
}

export function verifyKnowledgeSkillReview(review) {
  if (!review || !HASH.test(review.reviewSha256 || "") ||
      !HASH.test(review.proposalSha256 || "") || !HASH.test(review.guardianReceiptSha256 || "") ||
      typeof review.reviewerId !== "string" || !review.reviewerId ||
      !["approve_for_owner_review", "reject"].includes(review.verdict) ||
      review.status !== (review.verdict === "reject" ? "rejected" : "awaiting_owner_approval") ||
      !Number.isFinite(new Date(review.reviewedAt).getTime()) ||
      review.executionAllowed !== false) return false;
  const { reviewSha256, ...payload } = review;
  return digest(payload) === reviewSha256;
}

export async function reviewKnowledgeSkillProposal(proposal, {
  reviewerId, verdict, reviewedAt = new Date().toISOString(),
  expectedProposalSha256, guardianReceipt, verifyGuardianReceipt
} = {}) {
  if (!verifyKnowledgeSkillProposal(proposal) || proposal.proposalSha256 !== expectedProposalSha256) {
    throw new Error("KSE review requires the unchanged, integrity-checked proposed skill.");
  }
  const reviewer = required(reviewerId, "KSE reviewer", 128);
  if (reviewer === proposal.createdBy) throw new Error("KSE review must be independent of the proposal author.");
  if (!["approve_for_owner_review", "reject"].includes(verdict)) throw new Error("KSE review verdict is invalid.");
  if (!guardianReceipt || !HASH.test(guardianReceipt.receiptSha256 || "") || typeof verifyGuardianReceipt !== "function" ||
      await verifyGuardianReceipt(guardianReceipt, {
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

export function createKnowledgeSkillRepository({ store, evidenceRepository, verifyGuardianReceipt, ownerId } = {}) {
  if (!store || typeof store.getProposal !== "function" || typeof store.putProposal !== "function" ||
      typeof store.getReview !== "function" || typeof store.putReview !== "function") {
    throw new Error("KSE requires a persistent proposal and review store adapter.");
  }
  if (!evidenceRepository || typeof evidenceRepository.get !== "function") {
    throw new Error("KSE requires the verified Data Factory evidence repository.");
  }
  if (typeof verifyGuardianReceipt !== "function") {
    throw new Error("KSE requires a trusted GUARDIAN receipt verifier.");
  }
  const owner = required(ownerId, "KSE repository owner", 128);
  // The verifier must be a trusted server-side adapter backed by the persistent GUARDIAN audit store.
  // The store adapter must scope reads and writes to the owner and use immutable create-only writes.
  return Object.freeze({
    async propose(input) {
      if (input?.createdBy !== owner) throw new Error("KSE proposal author must match the repository owner.");
      const sourceIds = uniqueIds(input?.sourceIds, "KSE source references");
      const sources = await Promise.all(sourceIds.map(id => evidenceRepository.get(id)));
      if (sources.some(source => !source)) throw new Error("KSE cannot propose a skill from missing evidence records.");
      const proposal = createKnowledgeSkillProposal({ ...input, sourceIds, sources });
      const existing = await store.getProposal(proposal.skillId, owner);
      if (existing) {
        if (!verifyKnowledgeSkillProposal(existing) || existing.proposalSha256 !== proposal.proposalSha256) {
          throw new Error("KSE proposal IDs are immutable and cannot be rebound to different skill content.");
        }
        return { status: "existing", proposal: existing };
      }
      await store.putProposal(proposal, owner);
      const persisted = await store.getProposal(proposal.skillId, owner);
      if (!verifyKnowledgeSkillProposal(persisted) || persisted.proposalSha256 !== proposal.proposalSha256) {
        throw new Error("KSE proposal persistence verification failed after write.");
      }
      return { status: "stored", proposal: persisted };
    },
    async review(skillId, reviewInput) {
      if (!ID.test(skillId || "")) throw new Error("KSE skill proposal ID is invalid.");
      const proposal = await store.getProposal(skillId, owner);
      if (!verifyKnowledgeSkillProposal(proposal)) throw new Error("KSE stored proposal failed integrity verification.");
      if (await store.getReview(skillId, owner)) throw new Error("KSE proposal already has an immutable independent review.");
      const review = await reviewKnowledgeSkillProposal(proposal, {
        ...reviewInput,
        expectedProposalSha256: proposal.proposalSha256,
        verifyGuardianReceipt
      });
      await store.putReview(skillId, review, owner);
      const persisted = await store.getReview(skillId, owner);
      if (!verifyKnowledgeSkillReview(persisted) || persisted.reviewSha256 !== review.reviewSha256) {
        throw new Error("KSE review persistence verification failed after write.");
      }
      return persisted;
    },
    async getProposal(skillId) {
      if (!ID.test(skillId || "")) throw new Error("KSE skill proposal ID is invalid.");
      const proposal = await store.getProposal(skillId, owner);
      if (proposal && !verifyKnowledgeSkillProposal(proposal)) throw new Error("KSE stored proposal failed integrity verification.");
      return proposal || null;
    },
    async getReview(skillId) {
      if (!ID.test(skillId || "")) throw new Error("KSE skill proposal ID is invalid.");
      const review = await store.getReview(skillId, owner);
      if (review && !verifyKnowledgeSkillReview(review)) throw new Error("KSE stored review failed integrity verification.");
      return review || null;
    }
  });
}
