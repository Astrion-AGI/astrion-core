import test from "node:test";
import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import { handleCassiaWebhook, CassiaWebhookError } from "./webhook-handler.mjs";

const secret = "test-only-secret";
const timestamp = "1797440000";
const sign = (body) => "sha256=" + createHmac("sha256", secret)
  .update(`${timestamp}.${body}`).digest("hex");

function setup({ event, invoice = null, intent = null } = {}) {
  const rawBody = Buffer.from(JSON.stringify(event ?? {
    event: "invoice.confirmed", invoice_id: "inv-1",
  }));
  const calls = [];
  const tx = {
    insertWebhookOnce: async () => { calls.push("insert"); return true; },
    findPaymentIntentByProviderInvoice: async () => intent ?? {
      id: "pi-1", subscriptionId: "sub-1", amount: "19.00",
      chain: "tron:testnet", token: "USDT",
    },
    activateSubscription: async () => calls.push("activate"),
    markPaymentConfirmed: async () => calls.push("confirmed"),
    markPaymentObserved: async () => calls.push("observed"),
    markPaymentNeedsReview: async () => calls.push("review"),
    markPaymentExpired: async () => calls.push("expired"),
  };
  const repository = { transaction: async (fn) => fn(tx) };
  return {
    rawBody, calls, repository,
    getCassiaInvoice: async () => invoice ?? {
      id: "inv-1", status: "confirmed", chain: "tron:testnet",
      token: "USDT", amount: 19, received: 19,
    },
  };
}

test("activates only a canonical, fully paid, confirmed Tron Nile USDT invoice", async () => {
  const s = setup();
  const result = await handleCassiaWebhook({
    ...s, timestamp, signature: sign(s.rawBody.toString()), secret,
    nowSeconds: Number(timestamp), 
  });
  assert.equal(result.status, "activated");
  assert.deepEqual(s.calls, ["insert", "activate", "confirmed"]);
});

test("never activates on invoice.paid", async () => {
  const s = setup({ event: { event: "invoice.paid", invoice_id: "inv-1" } });
  const result = await handleCassiaWebhook({
    ...s, timestamp, signature: sign(s.rawBody.toString()), secret,
    nowSeconds: Number(timestamp),
  });
  assert.equal(result.status, "payment_observed_not_activated");
  assert.equal(s.calls.includes("activate"), false);
});

test("rejects canonical invoice on wrong network", async () => {
  const s = setup({ invoice: {
    id: "inv-1", status: "confirmed", chain: "eip155:56",
    token: "USDT", amount: 19, received: 19,
  }});
  await assert.rejects(handleCassiaWebhook({
    ...s, timestamp, signature: sign(s.rawBody.toString()), secret,
    nowSeconds: Number(timestamp),
  }), CassiaWebhookError);
});

test("rejects canonical invoice with underpayment", async () => {
  const s = setup({ invoice: {
    id: "inv-1", status: "confirmed", chain: "tron:testnet",
    token: "USDT", amount: 19, received: 18,
  }});
  await assert.rejects(handleCassiaWebhook({
    ...s, timestamp, signature: sign(s.rawBody.toString()), secret,
    nowSeconds: Number(timestamp),
  }), CassiaWebhookError);
});

test("rejects local expected-amount mismatch", async () => {
  const s = setup({ intent: {
    id: "pi-1", subscriptionId: "sub-1", amount: "20",
    chain: "tron:testnet", token: "USDT",
  }});
  const result = await handleCassiaWebhook({
    ...s, timestamp, signature: sign(s.rawBody.toString()), secret,
    nowSeconds: Number(timestamp),
  });
  assert.equal(result.status, "rejected_amount_mismatch");
  assert.equal(s.calls.includes("activate"), false);
});

test("requires canonical invoice lookup for confirmed events", async () => {
  const s = setup();
  await assert.rejects(handleCassiaWebhook({
    ...s, getCassiaInvoice: undefined, timestamp,
    signature: sign(s.rawBody.toString()), secret, nowSeconds: Number(timestamp),
  }), CassiaWebhookError);
});

test("rejects invalid signature before database work", async () => {
  const s = setup();
  await assert.rejects(handleCassiaWebhook({
    ...s, timestamp, signature: "sha256=" + "0".repeat(64), secret,
    nowSeconds: Number(timestamp),
  }), CassiaWebhookError);
  assert.deepEqual(s.calls, []);
});
