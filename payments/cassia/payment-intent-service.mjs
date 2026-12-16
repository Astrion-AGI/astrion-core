/**
 * ASTRION payment-intent orchestration — testnet-only.
 *
 * The repository adapter must reserve the idempotency key transactionally
 * before any provider request. Cassia invoice creation is not idempotent:
 * an uncertain request outcome must never be retried automatically.
 */
import { createTestnetUsdtInvoice } from "./cassia-client.mjs";

const PLANS = Object.freeze({
  test_monthly_19: Object.freeze({ amount: "19.00", currency: "USDT" }),
});

export class PaymentIntentError extends Error {
  constructor(message, code) {
    super(message);
    this.name = "PaymentIntentError";
    this.code = code;
  }
}

/**
 * Required repository methods:
 * - transaction(fn)
 * - tx.findByIdempotencyKey(tenantId, key)
 * - tx.reservePaymentIntent({tenantId, subscriptionId, idempotencyKey, planCode, amount, currency, chain})
 *   Must enforce UNIQUE(tenant_id, idempotency_key) and return the reserved row.
 * - tx.attachProviderInvoice(intentId, invoice)
 * - tx.markCreationOutcomeUnknown(intentId, reason)
 *
 * The caller must authenticate the customer and derive tenantId and
 * subscriptionId from trusted server-side records, never request JSON.
 */
export async function createPaymentIntent({
  tenantId,
  subscriptionId,
  idempotencyKey,
  planCode,
  repository,
  createInvoice = createTestnetUsdtInvoice,
}) {
  if (typeof tenantId !== "string" || !tenantId ||
      typeof subscriptionId !== "string" || !subscriptionId) {
    throw new PaymentIntentError("Authenticated tenant and subscription are required.", "invalid_context");
  }
  if (typeof idempotencyKey !== "string" ||
      !/^[A-Za-z0-9_-]{16,100}$/.test(idempotencyKey)) {
    throw new PaymentIntentError("A 16–100 character idempotency key is required.", "invalid_idempotency_key");
  }
  const plan = PLANS[planCode];
  if (!plan) throw new PaymentIntentError("Unknown or unavailable plan.", "unknown_plan");

  const reservation = await repository.transaction(async (tx) => {
    const existing = await tx.findByIdempotencyKey(tenantId, idempotencyKey);
    if (existing) return { existing };
    const created = await tx.reservePaymentIntent({
      tenantId,
      subscriptionId,
      idempotencyKey,
      planCode,
      amount: plan.amount,
      currency: plan.currency,
      chain: "tron:testnet",
    });
    return { created };
  });

  if (reservation.existing) {
    const existing = reservation.existing;
    if (existing.status === "pending" && existing.providerInvoice) {
      return { status: "existing_invoice", intent: existing };
    }
    if (existing.status === "creating" || existing.status === "creation_unknown") {
      return { status: "creation_outcome_unknown", intentId: existing.id, retryAllowed: false };
    }
    return { status: "existing_intent_requires_review", intent: existing, retryAllowed: false };
  }

  const intent = reservation.created;
  try {
    const invoice = await createInvoice({
      amount: plan.amount,
      orderId: intent.id,
    });
    if (
      invoice.testnet !== true ||
      invoice.chain !== "tron:testnet" ||
      invoice.token !== "USDT" ||
      invoice.amount !== plan.amount
    ) {
      await repository.transaction((tx) =>
        tx.markCreationOutcomeUnknown(intent.id, "Provider response failed ASTRION testnet invariants.")
      );
      throw new PaymentIntentError("Provider response failed testnet invoice checks.", "unsafe_provider_response");
    }
    await repository.transaction((tx) => tx.attachProviderInvoice(intent.id, invoice));
    return { status: "created", intentId: intent.id, invoice };
  } catch (error) {
    // A timeout or persistence failure may happen after Cassia created an
    // invoice. Preserve the reservation and require reconciliation; never
    // blindly issue another provider invoice for the same payment intent.
    await repository.transaction((tx) =>
      tx.markCreationOutcomeUnknown(intent.id, String(error?.message || "Unknown provider outcome.").slice(0, 500))
    );
    if (error instanceof PaymentIntentError) throw error;
    return { status: "creation_outcome_unknown", intentId: intent.id, retryAllowed: false };
  }
}
