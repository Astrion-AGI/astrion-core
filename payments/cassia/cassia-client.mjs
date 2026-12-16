/**
 * ASTRION Cassia adapter — testnet-only scaffold.
 * No production/mainnet chain is accepted by this module.
 */
const API_BASE = "https://cassiapay.com/api";
const TEST_CHAIN = "tron:testnet";

export class CassiaError extends Error {
  constructor(message, status = 0) {
    super(message);
    this.name = "CassiaError";
    this.status = status;
  }
}

export async function createTestnetUsdtInvoice({
  amount,
  orderId,
  apiKey = process.env.CASSIA_API_KEY,
  fetchImpl = fetch,
}) {
  if (!apiKey) throw new CassiaError("CASSIA_API_KEY is not configured.");
  if (typeof orderId !== "string" || !/^[A-Za-z0-9_-]{1,80}$/.test(orderId)) {
    throw new CassiaError("orderId must be 1–80 safe characters.");
  }

  // Keep amounts as decimal strings; do not use floating-point arithmetic.
  if (typeof amount !== "string" || !/^(?:0|[1-9]\d{0,7})(?:\.\d{1,6})?$/.test(amount)) {
    throw new CassiaError("amount must be a positive decimal string with up to 6 places.");
  }
  if (Number(amount) <= 0) throw new CassiaError("amount must be greater than zero.");

  const response = await fetchImpl(`${API_BASE}/invoices`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${apiKey}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      chain: TEST_CHAIN,
      token: "USDT",
      // Cassia's published API schema requires a JSON number.
      // Input remains a validated decimal string to avoid caller-side float handling.
      amount: Number(amount),
      metadata: { order_id: orderId, environment: "astrion_test" },
    }),
    signal: AbortSignal.timeout(15000),
  });

  const body = await response.json().catch(() => null);
  if (!response.ok) {
    throw new CassiaError(
      body?.error?.message || body?.message || `Cassia request failed (${response.status}).`,
      response.status,
    );
  }
  if (
    !body ||
    typeof body.id !== "string" ||
    typeof body.deposit_address !== "string" ||
    body.chain !== TEST_CHAIN ||
    body.token !== "USDT" ||
    body.status !== "pending"
  ) {
    throw new CassiaError("Cassia returned an unexpected invoice response.");
  }

  return {
    id: body.id,
    amount: String(body.amount),
    chain: body.chain,
    token: body.token,
    depositAddress: body.deposit_address,
    expiresAt: body.expires_at,
    status: body.status,
    orderId,
    testnet: true,
  };
}
