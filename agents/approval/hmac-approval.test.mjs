import test from "node:test";
import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import { createHmacApprovalVerifier, createTaskApprovalDigest } from "./hmac-approval.mjs";

const secret = "test-only-secret-with-at-least-32-bytes";
const founderId = "founder-user-123";
const task = {
  tenant_id: "11111111-1111-4111-8111-111111111111",
  queue_record_id: "22222222-2222-4222-8222-222222222222",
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

const consumed = new Set();
const verifier = createHmacApprovalVerifier({
  secret,
  founderId,
  now: () => 1_800_000_100_000,
  consumeNonce: async ({ nonce }) => {
    if (consumed.has(nonce)) return false;
    consumed.add(nonce);
    return true;
  },
});

test("accepts a valid, founder-bound, task-bound short-lived proof", async () => {
  assert.equal(await verifier({ task, taskId: task.task_id, approvalProof: issueProof() }), true);
});

test("consumes a valid proof only once", async () => {
  const proof = issueProof();
  assert.equal(await verifier({ task, taskId: task.task_id, approvalProof: proof }), true);
  assert.equal(await verifier({ task, taskId: task.task_id, approvalProof: proof }), false);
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

test("binds approvals to the tenant and immutable queue record", async () => {
  const proof = issueProof();
  assert.equal(await verifier({ task: { ...task, tenant_id: "33333333-3333-4333-8333-333333333333" }, taskId: task.task_id, approvalProof: proof }), false);
  assert.equal(await verifier({ task: { ...task, queue_record_id: "44444444-4444-4444-8444-444444444444" }, taskId: task.task_id, approvalProof: proof }), false);
  assert.equal(await verifier({ task: { ...task, tenant_id: undefined }, taskId: task.task_id, approvalProof: proof }), false);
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

test("requires strong secrets, founder identity and durable nonce consumer", () => {
  assert.throws(() => createHmacApprovalVerifier({ secret: "short", founderId, consumeNonce: async () => true }), /at least 32/);
  assert.throws(() => createHmacApprovalVerifier({ secret, founderId: " ", consumeNonce: async () => true }), /founder identity/);
  assert.throws(() => createHmacApprovalVerifier({ secret, founderId }), /durable atomic/);
});

test("fails closed when the nonce store errors or refuses consumption", async () => {
  const broken = createHmacApprovalVerifier({
    secret, founderId, now: () => 1_800_000_100_000,
    consumeNonce: async () => { throw new Error("database unavailable"); },
  });
  assert.equal(await broken({ task, taskId: task.task_id, approvalProof: issueProof() }), false);
  const refused = createHmacApprovalVerifier({
    secret, founderId, now: () => 1_800_000_100_000,
    consumeNonce: async () => false,
  });
  assert.equal(await refused({ task, taskId: task.task_id, approvalProof: issueProof() }), false);
});

test("rejects malformed invocation context", async () => {
  assert.equal(await verifier({ task, taskId: "WRONG", approvalProof: issueProof() }), false);
  assert.equal(await verifier({ taskId: task.task_id, approvalProof: issueProof() }), false);
});
