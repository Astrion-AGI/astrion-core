# ASTRION — Paddle Sandbox Integration Runbook

**Date:** 16 December 2026  
**Status:** Preparation only — no Paddle credentials received, no API calls made, no checkout built, no transactions created.

## Objective

Prepare a safe, testable Paddle Billing integration for ASTRION Business Assistant. Sandbox must be completed before any Live configuration. This runbook does not imply seller approval or commercial launch readiness.

## Current technical constraint

The current ASTRION public website is a static GitHub Pages site and the product prototype is a static HTML demo. A static frontend cannot safely create Paddle transactions using a secret API key. A production integration requires a server-side component (or trusted serverless functions) to create transactions and verify webhook signatures. Never put Paddle API keys, webhook secrets, or other private credentials in HTML, JavaScript shipped to browsers, GitHub, screenshots, or chat.

No checkout should be wired to the current proposed $19/$39 price hypotheses until customer validation and founder price approval. The public pricing page correctly says these are not offers currently available for purchase.

## Correct onboarding choice

On the Paddle Sandbox onboarding page, choose **“No, this is my first integration”**. Do not choose “I've already integrated” because no end-to-end Sandbox integration has been verified.

## Sandbox sequence

1. **Create catalog — Sandbox only**
   - Create a clearly named test product only after the founder confirms the intended test catalogue.
   - Use a non-commercial test price and clearly label it as test data; do not present it as ASTRION's approved commercial price.
   - Record the Sandbox product and price identifiers in a private deployment environment, not in the public repository.
2. **Choose integration architecture**
   - Keep the public site and demo static.
   - Add a small server-side API or serverless functions for transaction creation and webhook processing.
   - Keep API keys and webhook secrets in the hosting provider's encrypted environment variables.
   - Separate Sandbox and Live credentials and configuration.
3. **Build checkout**
   - Create transactions server-side using an approved product/price identifier.
   - Return only the transaction/checkout information required by the client.
   - Show clear product, billing interval, price, currency, taxes where applicable, cancellation and refund information.
   - Require explicit buyer action; never create a charge merely by visiting a page.
4. **Handle fulfillment**
   - Verify Paddle webhook signatures server-side before trusting events.
   - Make webhook processing idempotent; safely handle duplicate and out-of-order events.
   - Grant access only after a verified successful payment/subscription event.
   - Handle cancellation, past-due, refund, chargeback and subscription lifecycle events.
   - Do not store card data.
5. **Test**
   - Use Paddle's Sandbox test payment methods only.
   - Test successful checkout, declined/failed payment, cancellation, renewal, refund, duplicate webhook delivery, invalid signature, delayed events and entitlement revocation.
   - Confirm no Sandbox event can grant Live access and no Live credential is used in development.
6. **Seller and domain verification**
   - Complete accurate seller identity details only in Paddle's official dashboard.
   - Obtain written confirmation that the actual seller profile and payout destination are eligible before spending money or attempting Live activation.
   - Submit the real public domain only when product, support and legal pages are complete, live over HTTPS, and consistent with actual operations.
7. **Live release gate**
   - Require approved domain and seller verification, confirmed payout route and successful payout test, complete legal/support disclosures, production backend/security review, tested billing lifecycle, and explicit founder approval.
   - Keep Live disabled until every gate is signed off.

## Required secrets and configuration (never commit values)

- `PADDLE_ENV=sandbox`
- `PADDLE_API_KEY` — Sandbox secret, server-side only
- `PADDLE_CLIENT_TOKEN` — only if the chosen client integration requires it; treat according to Paddle's current guidance
- `PADDLE_WEBHOOK_SECRET` — server-side only
- `PADDLE_PRICE_ID` — Sandbox test price identifier
- Separate Live variables, created only after release approval

Do not put actual values in this document or in GitHub. Add a secret-scanning check before integration code is merged.

## Acceptance criteria

- Checkout transaction is created only server-side.
- Webhook signature verification is implemented and tested.
- Webhook handlers are idempotent and tolerate event retries.
- Subscription state and entitlements derive only from verified events and trusted server-side state.
- Cancellation/refund/failure events correctly update access.
- No secret appears in source, build output, browser network payloads, logs, or Git history.
- Sandbox and Live environments are isolated.
- No real customer data is used in Sandbox tests.
- No autonomous emails or customer messages are sent.
- Founder signs off before any Live configuration or commercial checkout is enabled.

## Current blockers

1. Founder must select “No, this is my first integration” in the Sandbox dashboard and share the next non-sensitive screen for guided completion.
2. Hosting/backend architecture is not yet selected or implemented.
3. Commercial pricing remains a hypothesis, not approved for sale.
4. Seller eligibility and payout route remain unconfirmed.
5. Public legal and support pages still contain incomplete items and require review.

## Decision

Proceed with Sandbox onboarding and architecture preparation only. Do not enable Live, publish a buy button, collect customer payments, or claim Paddle approval at this stage.
