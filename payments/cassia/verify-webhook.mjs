import { createHmac, timingSafeEqual } from "node:crypto";

const MAX_CLOCK_SKEW_SECONDS = 300;

/**
 * Verify Cassia's HMAC over `<timestamp>.<raw request body>`.
 * Pass the exact raw bytes received by the HTTP server, before JSON parsing.
 */
export function verifyCassiaWebhook({
  rawBody,
  timestamp,
  signature,
  secret = process.env.CASSIA_WEBHOOK_SECRET,
  nowSeconds = Math.floor(Date.now() / 1000),
}) {
  if (!secret || !rawBody || !timestamp || !signature) return false;

  const timestampNumber = Number(timestamp);
  if (!Number.isInteger(timestampNumber)) return false;
  if (Math.abs(nowSeconds - timestampNumber) > MAX_CLOCK_SKEW_SECONDS) return false;

  const receivedHex = String(signature).replace(/^sha256=/, "");
  if (!/^[a-f0-9]{64}$/i.test(receivedHex)) return false;

  const body = Buffer.isBuffer(rawBody) ? rawBody.toString("utf8") : String(rawBody);
  const expected = createHmac("sha256", secret)
    .update(`${timestamp}.${body}`, "utf8")
    .digest();

  const received = Buffer.from(receivedHex, "hex");
  return received.length === expected.length && timingSafeEqual(received, expected);
}

/**
 * Subscription entitlement policy:
 * - only a verified invoice.confirmed event can activate access;
 * - invoice.paid is provisional;
 * - underpaid, expired and unknown events never activate access.
 *
 * Persistence, invoice/order lookup, amount matching, and idempotency must be
 * implemented transactionally in the production database before deployment.
 */
export function classifyCassiaEvent(event) {
  if (event?.event === "invoice.confirmed") return "eligible_for_activation";
  if (event?.event === "invoice.paid") return "payment_seen_not_final";
  if (event?.event === "invoice.underpaid") return "manual_reconciliation_required";
  if (event?.event === "invoice.expired") return "expired";
  if (event?.event === "webhook.ping") return "test_ping";
  return "ignore";
}
