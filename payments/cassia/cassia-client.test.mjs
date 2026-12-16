import test from "node:test";
import assert from "node:assert/strict";
import { createTestnetUsdtInvoice, CassiaError } from "./cassia-client.mjs";

test("creates a Tron Nile test-USDT invoice only", async () => {
  let captured;
  const invoice = await createTestnetUsdtInvoice({
    amount: "19.00",
    orderId: "order_123",
    apiKey: "test-api-key",
    fetchImpl: async (url, options) => {
      captured = { url, options, body: JSON.parse(options.body) };
      return {
        ok: true,
        json: async () => ({
          id: "invoice-test-1",
          amount: 19,
          chain: "tron:testnet",
          token: "USDT",
          deposit_address: "TTestDepositAddress",
          expires_at: "2026-12-16T17:00:00Z",
          status: "pending",
        }),
      };
    },
  });
  assert.equal(captured.url, "https://cassiapay.com/api/invoices");
  assert.equal(captured.body.chain, "tron:testnet");
  assert.equal(captured.body.token, "USDT");
  assert.equal(captured.body.amount, "19.00");
  assert.equal(invoice.testnet, true);
  assert.equal(invoice.depositAddress, "TTestDepositAddress");
});

test("rejects a missing API key before making a request", async () => {
  await assert.rejects(
    createTestnetUsdtInvoice({
      amount: "19.00",
      orderId: "order_123",
      apiKey: "",
      fetchImpl: async () => { throw new Error("must not call network"); },
    }),
    CassiaError,
  );
});

test("rejects numeric amounts to avoid floating-point money handling", async () => {
  await assert.rejects(
    createTestnetUsdtInvoice({
      amount: 19,
      orderId: "order_123",
      apiKey: "test-api-key",
      fetchImpl: async () => { throw new Error("must not call network"); },
    }),
    CassiaError,
  );
});

test("rejects zero or malformed amounts", async () => {
  for (const amount of ["0", "0.000000", "1.1234567", "-1", "01.00"]) {
    await assert.rejects(
      createTestnetUsdtInvoice({
        amount,
        orderId: "order_123",
        apiKey: "test-api-key",
        fetchImpl: async () => { throw new Error("must not call network"); },
      }),
      CassiaError,
    );
  }
});
