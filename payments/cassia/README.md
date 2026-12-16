# ASTRION × Cassia — testnet integration scaffold

**Status:** Code scaffold committed; not connected to a Cassia account; not deployed; not yet run against Cassia testnet. No wallet, xpub, API key, webhook secret, or real funds have been supplied.

## What is included

- `cassia-client.mjs`: server-side invoice creation locked to Cassia's Tron Nile testnet and USDT.
- `verify-webhook.mjs`: HMAC-SHA256 signature verification over the raw request body, five-minute replay window, and event classification.
- `verify-webhook.test.mjs`: dependency-free Node tests for signature verification and event classification.
- `webhook-handler.mjs`: framework-neutral webhook processing service. It verifies signatures, fetches Cassia's canonical invoice on `invoice.confirmed`, checks testnet/token/full amount, and delegates deduplication plus entitlement activation to a transactional repository.
- `webhook-handler.test.mjs`: tests confirmed-only activation, canonical invoice checks, amount mismatch, and signature rejection.
- `schema.postgres.sql`: proposed PostgreSQL tables and unique constraints for payment intents and webhook-event deduplication. This is not applied to a live database.
- `cassia-client.test.mjs`: mocked API tests proving invoice requests are restricted to Tron Nile testnet USDT and reject unsafe amount inputs.
- `payment-intent-service.mjs`: reserves a local idempotency key before provider calls, uses a server-side fixed plan map, and refuses automatic retries after an uncertain outcome.
- `payment-intent-service.test.mjs`: tests reservation ordering, duplicate requests, unknown outcomes, arbitrary-plan rejection, and provider response invariants.

## Why Tron Nile first

Cassia's published testing guide identifies Tron Nile (`tron:testnet`) as its test network for USDT. Sepolia is also supported but its test stablecoin is USDC. This scaffold therefore uses Nile + USDT only. Mainnet chain identifiers are deliberately rejected by the client module.

**Credential clarification:** Cassia's current documentation describes project API keys as `csk_live_*`; it does not document a separate sandbox/test API-key class. The API key is a real credential, while testnet isolation is selected by the invoice chain (`tron:testnet`) and a wallet registered specifically for Nile. A key can potentially create mainnet invoices if another chain is passed, so keep it server-side and retain the hard-coded testnet allow-list. Do not generate/store the key until ASTRION has a secure server-side environment ready.

**Wallet setup warning:** Cassia's dashboard's one-click "Generate" wallet flow registers wallets for all five mainnet chains plus both testnets. Do not use that flow for this test. Create a dedicated test wallet offline and register only the Tron Nile xpub through the manual wallet connection flow. Never enter or upload a seed phrase; never use an exchange deposit address or a personal wallet holding funds.

## Run the local unit tests

Requires Node.js 18 or later:

```bash
node --test payments/cassia/*.test.mjs
```

These tests cover local signature and webhook-policy logic using mocks. They do not prove Cassia connectivity, actual API credentials, webhook delivery, database transaction behavior, or on-chain payment handling.

## Server integration contract

Use `createPaymentIntent` to reserve a unique local intent before contacting Cassia. Existing pending requests return the original invoice; uncertain creation outcomes are held for reconciliation and never automatically retried. The database adapter must implement the documented transactional repository methods.

The application backend must:
1. Authenticate the customer and derive the order/subscription from trusted server-side records. Never accept an arbitrary amount, plan, user ID, or entitlement from the browser.
2. Create a unique local payment-intent row before calling Cassia. Enforce a database uniqueness constraint on the local idempotency key because Cassia's invoice-create endpoint is not idempotent.
3. Use a server-side fixed plan-to-amount mapping. Keep amounts as decimal strings and validate against the expected order total.
4. Call `createTestnetUsdtInvoice` from the server only. Never expose `CASSIA_API_KEY` to the browser.
5. Display the returned deposit address, exact network (Tron Nile testnet), token (test USDT), amount and expiry. Clearly label this as test-only.
6. Receive the webhook using the exact raw request bytes. Verify `X-Cassia-Timestamp` and `X-Cassia-Signature` before parsing or trusting the event.
7. Persist verified webhook deliveries and deduplicate on `(event, invoice_id)` in a database transaction. Cassia retries deliveries; the handler must be idempotent.
8. Match invoice ID, order ID, token, chain and received amount to the stored payment intent. Reject mismatches and underpayments.
9. Activate access only after `invoice.confirmed`, not `invoice.paid`. The confirmed event should trigger a transactional, idempotent entitlement update.
10. Keep refunds manual and wallet-controlled. Cassia is non-custodial and cannot reverse or refund transfers.

## Required environment variables (values must never be committed)

- `CASSIA_API_KEY` — test project key, server-side only.
- `CASSIA_WEBHOOK_SECRET` — webhook signing secret, server-side only.
- No mainnet or production credentials are supported by this scaffold.

## Not implemented yet

- HTTP routes / deployment adapter and a concrete database repository implementation, including the transactional methods required by the payment-intent service.
- Applying the proposed PostgreSQL schema after the production database is selected; subscription lifecycle and reconciliation.
- QR rendering / customer checkout UI.
- Webhook endpoint registration or live Cassia API call.
- Authentication, tenant authorization, monitoring, rate limiting and abuse controls.
- Production refunds, cancellation and renewal handling.
- Provider, company, legal, sanctions, tax and foreign-exchange due diligence.

## Release restrictions

This is a testnet-only engineering scaffold, not a payment service or launch approval. Do not paste seed phrases, private keys, xpubs, API keys, webhook secrets, identity documents or bank details into chat or GitHub. Do not connect a real wallet or accept mainnet/customer payments until Cassia's legal identity, security, terms, data handling, support and service continuity are independently assessed, and the founder has written legal/foreign-exchange advice for the relevant residence and operating jurisdiction.
