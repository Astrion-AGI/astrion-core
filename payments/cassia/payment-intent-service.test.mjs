import test from "node:test";
import assert from "node:assert/strict";
import { createPaymentIntent, PaymentIntentError } from "./payment-intent-service.mjs";

function harness(existing = null) {
  const calls = [];
  const intent = { id: "intent_123", status: "creating" };
  const tx = {
    findByIdempotencyKey: async () => existing,
    reservePaymentIntent: async (row) => { calls.push(["reserve", row]); return intent; },
    attachProviderInvoice: async (id, invoice) => calls.push(["attach", id, invoice]),
    markCreationOutcomeUnknown: async (id, reason) => calls.push(["unknown", id, reason]),
  };
  return {
    calls,
    repository: { transaction: async (fn) => fn(tx) },
    createInvoice: async (args) => {
      calls.push(["provider", args]);
      return {
        id: "cassia_inv_1", amount: "19.00", chain: "tron:testnet",
        token: "USDT", testnet: true, depositAddress: "TTest",
      };
    },
  };
}

const base = {
  tenantId: "tenant_1",
  subscriptionId: "sub_1",
  idempotencyKey: "client_request_key_123",
  planCode: "test_monthly_19",
};

test("reserves before provider call and creates only fixed-price Nile USDT invoice", async () => {
  const h = harness();
  const result = await createPaymentIntent({ ...base, ...h });
  assert.equal(result.status, "created");
  assert.deepEqual(h.calls.map((x) => x[0]), ["reserve", "provider", "attach"]);
  assert.equal(h.calls[0][1].amount, "19.00");
  assert.equal(h.calls[0][1].chain, "tron:testnet");
  assert.equal(h.calls[1][1].amount, "19.00");
});

test("returns an existing pending invoice without calling provider again", async () => {
  const h = harness({ id: "intent_old", status: "pending", providerInvoice: { id: "inv_old" } });
  const result = await createPaymentIntent({ ...base, ...h });
  assert.equal(result.status, "existing_invoice");
  assert.equal(h.calls.length, 0);
});

test("never retries an existing uncertain creation", async () => {
  const h = harness({ id: "intent_old", status: "creating" });
  const result = await createPaymentIntent({ ...base, ...h });
  assert.equal(result.status, "creation_outcome_unknown");
  assert.equal(result.retryAllowed, false);
  assert.equal(h.calls.length, 0);
});

test("does not call provider for a browser-selected arbitrary plan", async () => {
  const h = harness();
  await assert.rejects(
    createPaymentIntent({ ...base, planCode: "freeform_999", ...h }),
    PaymentIntentError,
  );
  assert.equal(h.calls.length, 0);
});

test("marks uncertain provider outcomes and never auto-retries", async () => {
  const h = harness();
  h.createInvoice = async () => { throw new Error("network timeout"); };
  const result = await createPaymentIntent({ ...base, ...h });
  assert.equal(result.status, "creation_outcome_unknown");
  assert.equal(result.retryAllowed, false);
  assert.deepEqual(h.calls.map((x) => x[0]), ["reserve", "unknown"]);
});

test("rejects unsafe provider response", async () => {
  const h = harness();
  h.createInvoice = async () => ({
    id: "mainnet_invoice", amount: "19.00", chain: "tron:mainnet",
    token: "USDT", testnet: false,
  });
  await assert.rejects(
    createPaymentIntent({ ...base, ...h }),
    PaymentIntentError,
  );
  assert.equal(h.calls.some((x) => x[0] === "unknown"), true);
});
