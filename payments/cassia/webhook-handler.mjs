import { verifyCassiaWebhook } from "./verify-webhook.mjs";

const TEST_CHAIN = "tron:testnet";
const TOKEN = "USDT";

export class CassiaWebhookError extends Error {
  constructor(message, status = 400) {
    super(message);
    this.name = "CassiaWebhookError";
    this.status = status;
  }
}

function toMicrounits(value) {
  const text = typeof value === "number" ? String(value) : value;
  if (typeof text !== "string" || !/^(?:0|[1-9]\\d*)(?:\\.\\d{1,6})?$/.test(text)) {
    throw new CassiaWebhookError("Invalid Cassia decimal amount.");
  }
  const [whole, fraction = ""] = text.split(".");
  return BigInt(whole) * 1_000_000n + BigInt((fraction + "000000").slice(0, 6));
}

function parseEvent(rawBody) {
  let event;
  try {
    event = JSON.parse(Buffer.isBuffer(rawBody) ? rawBody.toString("utf8") : String(rawBody));
  } catch {
    throw new CassiaWebhookError("Malformed webhook JSON.");
  }
  if (!event || typeof event !== "object" || Array.isArray(event)) {
    throw new CassiaWebhookError("Webhook body must be an object.");
  }
  if (typeof event.event !== "string" || typeof event.invoice_id !== "string" || !event.invoice_id) {
    throw new CassiaWebhookError("Missing event or invoice_id.");
  }
  return event;
}

/**
 * Framework-neutral webhook service.
 *
 * repository.transaction(callback) must provide a real DB transaction.
 * tx.insertWebhookOnce must enforce UNIQUE(provider, event_type, invoice_id).
 * tx.findPaymentIntentByProviderInvoice must scope to this Cassia project.
 * tx.activateSubscription must be idempotent and write the entitlement in this
 * same transaction. No network calls are made while the DB transaction is open.
 *
 * getCassiaInvoice(invoiceId) must call authenticated GET /api/invoices/:id.
 */
export async function handleCassiaWebhook({
  rawBody,
  timestamp,
  signature,
  secret,
  nowSeconds,
  repository,
  getCassiaInvoice,
}) {
  if (!verifyCassiaWebhook({ rawBody, timestamp, signature, secret, nowSeconds })) {
    throw new CassiaWebhookError("Invalid webhook signature or timestamp.", 401);
  }

  const event = parseEvent(rawBody);
  const supported = new Set([
    "invoice.paid", "invoice.confirmed", "invoice.underpaid",
    "invoice.expired", "webhook.ping",
  ]);
  if (!supported.has(event.event)) return { status: "ignored_unsupported_event" };
  if (event.event === "webhook.ping") return { status: "test_ping" };

  // Cassia's confirmed event intentionally omits transaction details. Fetch the
  // canonical invoice before activation; never infer payment from the webhook alone.
  let canonicalInvoice = null;
  if (event.event === "invoice.confirmed") {
    if (typeof getCassiaInvoice !== "function") {
      throw new CassiaWebhookError("Canonical Cassia invoice lookup is required.", 503);
    }
    canonicalInvoice = await getCassiaInvoice(event.invoice_id);
    if (
      !canonicalInvoice ||
      canonicalInvoice.id !== event.invoice_id ||
      canonicalInvoice.status !== "confirmed" ||
      canonicalInvoice.chain !== TEST_CHAIN ||
      canonicalInvoice.token !== TOKEN
    ) {
      throw new CassiaWebhookError("Cassia invoice is not a confirmed ASTRION testnet USDT invoice.", 409);
    }
    if (toMicrounits(canonicalInvoice.amount) !== toMicrounits(canonicalInvoice.received)) {
      throw new CassiaWebhookError("Cassia invoice amount is not fully received.", 409);
    }
  }

  return repository.transaction(async (tx) => {
    const inserted = await tx.insertWebhookOnce({
      provider: "cassia",
      eventType: event.event,
      invoiceId: event.invoice_id,
      payload: event,
    });
    if (!inserted) return { status: "duplicate" };

    const intent = await tx.findPaymentIntentByProviderInvoice("cassia", event.invoice_id);
    if (!intent) return { status: "unmatched_invoice" };

    if (intent.chain !== TEST_CHAIN || intent.token !== TOKEN) {
      return { status: "rejected_network_or_token_mismatch" };
    }

    if (event.event === "invoice.paid") {
      await tx.markPaymentObserved(intent.id);
      return { status: "payment_observed_not_activated" };
    }
    if (event.event === "invoice.underpaid") {
      await tx.markPaymentNeedsReview(intent.id);
      return { status: "underpaid_review" };
    }
    if (event.event === "invoice.expired") {
      await tx.markPaymentExpired(intent.id);
      return { status: "expired" };
    }
    if (event.event === "invoice.confirmed") {
      if (toMicrounits(canonicalInvoice.amount) !== toMicrounits(intent.amount)) {
        return { status: "rejected_amount_mismatch" };
      }
      await tx.activateSubscription(intent.subscriptionId, {
        paymentIntentId: intent.id,
        providerInvoiceId: event.invoice_id,
        confirmedAt: new Date().toISOString(),
      });
      await tx.markPaymentConfirmed(intent.id);
      return { status: "activated" };
    }
    return { status: "ignored" };
  });
}
