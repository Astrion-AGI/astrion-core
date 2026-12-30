import test from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { createKnowledgeSourceRecord, createKnowledgeSkillProposal, reviewKnowledgeSkillProposal, createKnowledgeSkillRepository, verifyKnowledgeSkillProposal, verifyKnowledgeSkillReview } from "./knowledge-skill-engine.mjs";

function canonicalJson(value) {
  if (Array.isArray(value)) return "[" + value.map(canonicalJson).join(",") + "]";
  if (value && typeof value === "object") return "{" + Object.keys(value).sort().map(key => JSON.stringify(key) + ":" + canonicalJson(value[key])).join(",") + "}";
  return JSON.stringify(value);
}
function hash(value) { return createHash("sha256").update(value, "utf8").digest("hex"); }
function dataFactorySource() {
  const content = "Evidence collected by the Data Factory.";
  const payload = {
    schemaVersion: 1, recordId: "evidence-factory-001",
    sourceUrl: "https://example.org/data-factory", sourceTitle: "Data Factory evidence",
    collectedAt: "2026-12-30T09:00:00.000Z", collectorId: "astrion-evo-browser-research",
    contentType: "text/html", license: "unknown", metadata: { language: "en" }, content,
    contentSha256: hash(content)
  };
  return { ...payload, recordSha256: hash(canonicalJson(payload)) };
}

const source = createKnowledgeSourceRecord({
  sourceId: "evidence-source-001", uri: "https://example.org/engineering",
  title: "Engineering reference", content: "A reproducible method with measurable acceptance criteria.",
  capturedBy: "data-factory", license: "CC-BY-4.0", capturedAt: "2026-12-30T09:00:00.000Z"
});

function proposal() {
  return createKnowledgeSkillProposal({
    skillId: "skill-proposal-001", title: "Evidence-based test planning",
    objective: "Convert a verified engineering source into a bounded test plan.",
    role: "analyst",
    steps: ["Identify the claim.", "Link each claim to a source.", "Define a measurable acceptance test."],
    preconditions: ["Source integrity is verified."],
    verification: "All claims have source references and a reproducible test.",
    rollback: "Keep the proposal inactive and return to its source evidence.",
    sourceIds: [source.sourceId], sources: [source], createdBy: "founder-owner",
    riskLevel: "low", createdAt: "2026-12-30T10:00:00.000Z"
  });
}

test("creates standalone public knowledge-source records and rejects private URLs", () => {
  const item = createKnowledgeSourceRecord({
    sourceId: "knowledge-source-001", uri: "https://example.org/reference",
    title: "Reference", content: "Verified source content.", capturedBy: "data-factory",
    license: "CC-BY-4.0"
  });
  assert.match(item.recordSha256, /^[a-f0-9]{64}$/);
  assert.throws(() => createKnowledgeSourceRecord({
    sourceId: "knowledge-source-002", uri: "https://127.0.0.1/private",
    title: "Private", content: "x", capturedBy: "data-factory"
  }), /public HTTPS/);
});

test("accepts Data Factory records only when their content and canonical record hashes verify", () => {
  const evidence = dataFactorySource();
  const item = createKnowledgeSkillProposal({
    skillId: "skill-data-factory-001", title: "Research evidence synthesis",
    objective: "Build a traceable synthesis from validated research records.",
    role: "analyst", steps: ["Read evidence.", "Trace claims to sources."],
    verification: "Every claim links to a verified record.", rollback: "Keep as inactive proposal.",
    sourceIds: [evidence.recordId], sources: [evidence], createdBy: "founder-owner",
    createdAt: "2026-12-30T10:00:00.000Z"
  });
  assert.equal(item.sourceEvidence[0].sourceId, evidence.recordId);
  assert.equal(item.sourceEvidence[0].recordSha256, evidence.recordSha256);
  assert.throws(() => createKnowledgeSkillProposal({
    skillId: "skill-data-factory-002", title: "Invalid evidence",
    objective: "Test tamper rejection.", role: "analyst",
    steps: ["Use source."], verification: "Verify.", rollback: "Do not activate.",
    sourceIds: [evidence.recordId], sources: [{ ...evidence, content: "tampered" }],
    createdBy: "founder-owner"
  }), /integrity-checked knowledge sources/);
});

test("creates an inactive, provenance-linked skill proposal from Data Factory evidence", () => {
  const item = proposal();
  assert.equal(item.status, "proposed");
  assert.equal(item.executionAllowed, false);
  assert.equal(item.sourceEvidence[0].sourceId, source.sourceId);
  assert.equal(item.sourceEvidence[0].recordSha256, source.recordSha256);
  assert.match(item.proposalSha256, /^[a-f0-9]{64}$/);
  assert.equal(verifyKnowledgeSkillProposal(Object.fromEntries(Object.entries(item).reverse())), true);
});

test("requires independent review and keeps approval separate from execution", async () => {
  const item = proposal();
  await assert.rejects(reviewKnowledgeSkillProposal(item, {
    reviewerId: "founder-owner", verdict: "approve_for_owner_review", expectedProposalSha256: item.proposalSha256
  }), /independent/);
  const receipt = {
    receiptSha256: "c".repeat(64), proposalSha256: item.proposalSha256,
    reviewerId: "guardian-reviewer", verdict: "approve_for_owner_review"
  };
  const verifyGuardianReceipt = async (candidate, expected) =>
    candidate.receiptSha256 === receipt.receiptSha256 &&
    candidate.proposalSha256 === expected.proposalSha256 &&
    candidate.reviewerId === expected.reviewerId && candidate.verdict === expected.verdict;
  await assert.rejects(reviewKnowledgeSkillProposal(item, {
    reviewerId: "guardian-reviewer", verdict: "approve_for_owner_review",
    expectedProposalSha256: item.proposalSha256
  }), /verified independent GUARDIAN receipt/);
  const review = await reviewKnowledgeSkillProposal(item, {
    reviewerId: "guardian-reviewer", verdict: "approve_for_owner_review",
    expectedProposalSha256: item.proposalSha256, guardianReceipt: receipt, verifyGuardianReceipt
  });
  assert.equal(review.status, "awaiting_owner_approval");
  assert.equal(review.executionAllowed, false);
  assert.equal(review.guardianReceiptSha256, receipt.receiptSha256);
  await assert.rejects(reviewKnowledgeSkillProposal(item, {
    reviewerId: "guardian-reviewer", verdict: "approve_for_owner_review",
    expectedProposalSha256: item.proposalSha256, guardianReceipt: { ...receipt, proposalSha256: "0".repeat(64) },
    verifyGuardianReceipt
  }), /verified independent GUARDIAN receipt/);
  await assert.rejects(reviewKnowledgeSkillProposal(item, {
    reviewerId: "guardian-reviewer", verdict: "approve_for_owner_review",
    expectedProposalSha256: "0".repeat(64), guardianReceipt: receipt, verifyGuardianReceipt
  }), /unchanged/);
});

test("rejects skills without verified source links or with unsupported roles", () => {
  const base = {
    skillId: "skill-proposal-002", title: "Safe skill", objective: "Test", role: "analyst",
    steps: ["Test step"], verification: "Check result", rollback: "Do not activate",
    sourceIds: ["evidence-source-999"], sources: [source], createdBy: "founder-owner"
  };
  assert.throws(() => createKnowledgeSkillProposal(base), /integrity-checked knowledge sources/);
  assert.throws(() => createKnowledgeSkillProposal({
    ...base, sourceIds: [source.sourceId], sources: [{ ...source, content: "tampered evidence" }]
  }), /integrity-checked knowledge sources/);
  assert.throws(() => createKnowledgeSkillProposal({ ...base, sourceIds: [source.sourceId], role: "executor" }), /role is not registered/);
});

test("persists evidence-linked KSE proposals and verified reviews through repository adapters", async () => {
  const proposed = proposal();
  const { schemaVersion, proposalSha256, sourceEvidence, status, executionAllowed, ...input } = proposed;
  const proposals = new Map();
  const reviews = new Map();
  const receipt = {
    receiptSha256: "d".repeat(64), proposalSha256: proposed.proposalSha256,
    reviewerId: "guardian-reviewer", verdict: "approve_for_owner_review"
  };
  const repository = createKnowledgeSkillRepository({
    ownerId: "founder-owner",
    evidenceRepository: { async get(id) { return id === source.sourceId ? source : null; } },
    store: {
      async getProposal(id) { return proposals.get(id) || null; },
      async putProposal(item) { proposals.set(item.skillId, structuredClone(item)); },
      async getReview(id) { return reviews.get(id) || null; },
      async putReview(id, item) { reviews.set(id, structuredClone(item)); }
    },
    async verifyGuardianReceipt(candidate, expected) {
      return candidate.receiptSha256 === receipt.receiptSha256 &&
        candidate.proposalSha256 === expected.proposalSha256 &&
        candidate.reviewerId === expected.reviewerId && candidate.verdict === expected.verdict;
    }
  });
  await assert.rejects(repository.propose({ ...input, createdBy: "different-owner" }), /must match the repository owner/);
  const saved = await repository.propose(input);
  assert.equal(saved.status, "stored");
  assert.equal(verifyKnowledgeSkillProposal(saved.proposal), true);
  assert.equal((await repository.propose(input)).status, "existing");
  const review = await repository.review(proposed.skillId, {
    reviewerId: "guardian-reviewer", verdict: "approve_for_owner_review", guardianReceipt: receipt
  });
  assert.equal(review.status, "awaiting_owner_approval");
  assert.equal(review.executionAllowed, false);
  assert.equal(verifyKnowledgeSkillReview(review), true);
  assert.equal(verifyKnowledgeSkillReview(Object.fromEntries(Object.entries(review).reverse())), true);
  assert.equal((await repository.getReview(proposed.skillId)).reviewSha256, review.reviewSha256);
  reviews.set(proposed.skillId, { ...review, status: "approved" });
  await assert.rejects(repository.getReview(proposed.skillId), /integrity verification/);
  reviews.set(proposed.skillId, structuredClone(review));
  await assert.rejects(repository.review(proposed.skillId, {
    reviewerId: "guardian-reviewer", verdict: "approve_for_owner_review", guardianReceipt: receipt
  }), /already has an immutable/);
  proposals.set(proposed.skillId, { ...proposed, title: "tampered" });
  await assert.rejects(repository.getProposal(proposed.skillId), /integrity verification/);
});
