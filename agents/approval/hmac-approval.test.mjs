import test from "node:test";
import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import { createHmacApprovalVerifier, createTaskApprovalDigest } from "./hmac-approval.mjs";

const secret = "test-only-secret-with-at-least-32-bytes";
const founderId = "founder-user-123";
const task = {
  task_id: "ASTRION-APPROVAL-01",
  objective: "Review the release plan",
  owner_agent: "FORGE",
  deliverable: "A reviewed release plan",
  acceptance_criteria: ["No unreviewed production changes"],
  requested_actions: ["production_release"],
  risk_level: "high",
  approval_required: true,
  approval_reason: "Founder review",
  inputs: [{ description: "Release checklist", classification: "internal" }],
};
let serial = 0;

function issueProof(overrides = {}, signingSecret = secret) {
  const now = 1_800_000_000;
  const claims = {
    v: 1,
    iss: "astrion-approval-service",
    aud: "astrion-agent-runtime",
    sub: founderId,
    task_id: task.task_id,
    task_digest: createTaskApprovalDigest(task),
    decision: "approve",
    iat: now,
    exp: now + 300,
    jti: `test-nonce-${String(++serial).padStart(8, "0")}`,
    ...overrides,
  };
  const payload = Buffer.from(JSON.stringify(claims)).toString("base64url");
  const signature = createHmac("sha256", signingSecret).update(payload).digest("base64url");
  return `${payload}.${signature}`;
}

const verifier = createHmacApprovalVerifier({
  secret, founderId, now: () => 1_800_000_100_000,
});

test("accepts a valid, founder-bound, task-bound short-lived proof", async () => {
  assert.equal(await verifier({ task, taskId: task.task_id, approvalProof: issueProof() }), true);
});

test("rejects missing, malformed and forged proofs", async () => {
  assert.equal(await verifier({ task, taskId: task.task_id, approvalProof: null }), false);
  assert.equal(await verifier({ task, taskId: task.task_id, approvalProof: "forged" }), false);
  assert.equal(await verifier({ task, taskId: task.task_id, approvalProof: issueProof({}, "wrong-signing-secret-that-is-long-enough") }), false);
});

test("rejects a proof signed for another founder or task", async () => {
  assert.equal(await verifier({ task, taskId: task.task_id, approvalProof: issueProof({ sub: "someone-else" }) }), false);
  assert.equal(await verifier({ task, taskId: "ASTRION-OTHER", approvalProof: issueProof() }), false);
});

test("rejects expired, future-dated and overlong approvals", async () => {
  assert.equal(await verifier({ task, taskId: task.task_id, approvalProof: issueProof({ iat: 1_799_999_000, exp: 1_799_999_300 }) }), false);
  assert.equal(await verifier({ task, taskId: task.task_id, approvalProof: issueProof({ iat: 1_800_000_200, exp: 1_800_000_300 }) }), false);
  assert.equal(await verifier({ task, taskId: task.task_id, approvalProof: issueProof({ exp: 1_800_002_000 }) }), false);
});

test("rejects task edits after approval was issued", async () => {
  const proof = issueProof();
  const changed = { ...task, requested_actions: ["send_external_messages"] };
  assert.equal(await verifier({ task: changed, taskId: task.task_id, approvalProof: proof }), false);
});

test("rejects invalid decisions, audiences and additional claims", async () => {
  assert.equal(await verifier({ task, taskId: task.task_id, approvalProof: issueProof({ decision: "deny" }) }), false);
  assert.equal(await verifier({ task, taskId: task.task_id, approvalProof: issueProof({ aud: "other-service" }) }), false);
  assert.equal(await verifier({ task, taskId: task.task_id, approvalProof: issueProof({ admin: true }) }), false);
});

test("requires a sufficiently strong secret and configured founder identity", () => {
  assert.throws(() => createHmacApprovalVerifier({ secret: "short", founderId }), /at least 32/);
  assert.throws(() => createHmacApprovalVerifier({ secret, founderId: " " }), /founder identity/);
});

test("rejects malformed invocation context", async () => {
  assert.equal(await verifier({ task, taskId: "WRONG", approvalProof: issueProof() }), false);
  assert.equal(await verifier({ taskId: task.task_id, approvalProof: issueProof() }), false);
});
