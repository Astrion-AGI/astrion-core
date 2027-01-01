import test from "node:test";
import assert from "node:assert/strict";
import { createVilforgeGuardianHttpReviewer } from "./vilforge-guardian-review-client.mjs";

const context = {
  missionId: "astrion-inferno-r",
  taskId: "inferno-task-0001",
  sourceCommit: "a".repeat(40),
  taskHash: "b".repeat(64),
  evidenceHash: "c".repeat(64),
  missionRevision: 3,
  missionHeadHash: "d".repeat(64)
};

function response(body, { ok = true, status = 200 } = {}) {
  return { ok, status, async text() { return JSON.stringify(body); } };
}

test("sends exact mission binding to a fixed HTTPS endpoint and returns signed envelope", async () => {
  let request;
  const signed = { payload: { reviewerId: "pinned-reviewer" }, signature: "c2ln" };
  const reviewer = createVilforgeGuardianHttpReviewer({
    endpoint: "https://guardian.example/review",
    bearerToken: "secret-token",
    fetchImpl: async (url, options) => {
      request = { url, options };
      return response(signed);
    }
  });
  assert.deepEqual(await reviewer.review(context), signed);
  assert.equal(request.url, "https://guardian.example/review");
  assert.equal(request.options.method, "POST");
  assert.equal(request.options.redirect, "error");
  assert.equal(request.options.headers.authorization, "Bearer secret-token");
  assert.deepEqual(JSON.parse(request.options.body), context);
});

test("rejects insecure or mutable endpoint URLs", () => {
  for (const endpoint of [
    "http://guardian.example/review",
    "https://user:pass@guardian.example/review",
    "https://guardian.example/review?redirect=elsewhere",
    "https://guardian.example/review#fragment"
  ]) {
    assert.throws(() => createVilforgeGuardianHttpReviewer({ endpoint }), /HTTPS review endpoint/);
  }
});

test("rejects incomplete mission binding before network access", async () => {
  let called = false;
  const reviewer = createVilforgeGuardianHttpReviewer({
    endpoint: "https://guardian.example/review",
    fetchImpl: async () => { called = true; return response({}); }
  });
  await assert.rejects(reviewer.review({ ...context, evidenceHash: "invalid" }), /incomplete mission binding/);
  assert.equal(called, false);
});

test("rejects endpoint errors, malformed envelopes and oversized responses", async () => {
  const failed = createVilforgeGuardianHttpReviewer({
    endpoint: "https://guardian.example/review",
    fetchImpl: async () => response({}, { ok: false, status: 503 })
  });
  await assert.rejects(failed.review(context), /HTTP 503/);

  const malformed = createVilforgeGuardianHttpReviewer({
    endpoint: "https://guardian.example/review",
    fetchImpl: async () => response({ payload: {}, signature: 7 })
  });
  await assert.rejects(malformed.review(context), /missing its signed receipt/);

  const oversized = createVilforgeGuardianHttpReviewer({
    endpoint: "https://guardian.example/review",
    fetchImpl: async () => ({ ok: true, status: 200, async text() { return "x".repeat(33_000); } })
  });
  await assert.rejects(oversized.review(context), /size limit/);
});
