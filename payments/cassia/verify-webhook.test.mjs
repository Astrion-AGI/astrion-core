import test from "node:test";
import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import { classifyCassiaEvent, verifyCassiaWebhook } from "./verify-webhook.mjs";

const secret = "test-secret-only";
const timestamp = "1797440000";
const rawBody = Buffer.from(JSON.stringify({ event: "invoice.confirmed", invoice_id: "test-1" }));
const signature = "sha256=" + createHmac("sha256", secret)
  .update(`${timestamp}.${rawBody.toString("utf8")}`)
  .digest("hex");

test("accepts a valid signed webhook within the replay window", () => {
  assert.equal(verifyCassiaWebhook({
    rawBody, timestamp, signature, secret, nowSeconds: Number(timestamp) + 30,
  }), true);
});

test("rejects a modified body", () => {
  assert.equal(verifyCassiaWebhook({
    rawBody: Buffer.from("{}"), timestamp, signature, secret, nowSeconds: Number(timestamp),
  }), false);
});

test("rejects an expired timestamp", () => {
  assert.equal(verifyCassiaWebhook({
    rawBody, timestamp, signature, secret, nowSeconds: Number(timestamp) + 301,
  }), false);
});

test("rejects malformed signatures", () => {
  assert.equal(verifyCassiaWebhook({
    rawBody, timestamp, signature: "sha256=bad", secret, nowSeconds: Number(timestamp),
  }), false);
});

test("only confirmed invoices are eligible for activation", () => {
  assert.equal(classifyCassiaEvent({ event: "invoice.confirmed" }), "eligible_for_activation");
  assert.equal(classifyCassiaEvent({ event: "invoice.paid" }), "payment_seen_not_final");
  assert.equal(classifyCassiaEvent({ event: "invoice.underpaid" }), "manual_reconciliation_required");
  assert.equal(classifyCassiaEvent({ event: "invoice.expired" }), "expired");
});
