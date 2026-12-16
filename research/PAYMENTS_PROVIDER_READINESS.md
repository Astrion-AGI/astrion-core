# ASTRION — Payment Provider Readiness and Verification

**Updated:** 16 December 2026  
**Status:** Official-document review completed; no provider account submitted, no approval received, and no payouts tested.

## Executive finding

Paddle is currently the strongest low-friction payment-provider candidate to investigate for ASTRION's SaaS product because its official supplier policy says it works with software businesses worldwide except for a named unsupported-country list. Tunisia does not appear on that list as reviewed on 16 December 2026.

This is **not** a statement that ASTRION or its founder has been approved. Paddle retains risk/compliance discretion, requires identity and possibly business verification, and requires a live product domain review before checkout can go live.

Stripe is not directly available to a business operating from a country absent from Stripe's supported-country list. A Stripe account in another country requires genuine local arrangements, not just a foreign customer base.

## Provider comparison

| Provider | Current evidence | Main requirements / limitations | ASTRION status |
|---|---|---|---|
| Paddle (Merchant of Record) | Official policy says software suppliers are supported worldwide except the published unsupported list. Tunisia is not named in that list. | Domain review, identity verification, business verification where applicable, manual risk review; payout method and bank acceptance must be confirmed for actual circumstances. | First provider to request written eligibility and payout confirmation from. |
| Stripe | Official supported-country list includes US, Canada, UK, Australia and many European countries, but not Tunisia. | Foreign-country account requires legal entity, tax ID, physical location, phone, government ID, working website and physical bank account in the target country (with limited exceptions). | Do not attempt foreign account unless ASTRION genuinely establishes a compliant local entity and operating footprint. |
| Stripe Atlas | Stripe markets US company incorporation from abroad. | Incorporation is only one part of legal, tax, banking, ongoing filing, ownership and operating obligations. It is not an automatic solution or an approval guarantee. | Research only; no commitment or spending. |
| Other Merchant-of-Record providers | Alternatives exist and may have different seller/payout eligibility rules. | Must verify the exact seller country, tax residence, identity document, legal entity, payout bank and SaaS eligibility in official terms. | Keep as fallback comparison after Paddle's written answer. |

## Paddle official process and costs

### Supplier eligibility and verification

Paddle's supplier policy states it works with software businesses anywhere except the countries on its unsupported list. It also says it may request further information before processing orders or releasing payouts for risk and compliance reasons.

Paddle's account-verification process includes:
1. Domain review.
2. Business verification (not required for individuals or sole traders).
3. Identity verification.

For a registered business, Paddle may ask for government-issued registration documents and ownership details showing individuals/entities owning more than 25%. For identity verification, an owner or sole trader may be asked for government ID and proof of address, and sometimes a liveness check.

### Domain readiness

Before approval, Paddle expects the product website to clearly show:
- what the product does;
- pricing or a pricing page (a screenshot can be accepted if pricing is not yet public);
- features/deliverables;
- accessible Terms and Conditions;
- Refund Policy;
- Privacy Policy;
- company/sole-proprietor name in legal terms;
- live HTTPS website;
- a domain directly related to the product.

ASTRION must not apply with misleading, placeholder or incomplete legal claims. Product descriptions must accurately say the current demo is a prototype until the real service is ready.

### Payouts

Paddle's official payout guide says:
- payouts are monthly, not on-demand;
- balance above the selected minimum threshold (minimum $100) is processed at the start of the month;
- payout is sent by the 15th;
- arrival can take up to three working days after sending;
- payout methods include wire transfer or Payoneer;
- a $15 SWIFT fee may apply in some countries, and banks can add charges.

The actual available method, receiving bank acceptance, currency conversion and total fees must be confirmed for ASTRION's real account.

### Published standard pricing

Paddle's public pay-as-you-go pricing page currently advertises **5% + $0.50 per checkout transaction**, with no monthly fee on that plan. Confirm the applicable rate, product category, refunds/chargebacks, FX and any special conditions with Paddle before relying on it in unit economics.

## Questions to send Paddle before onboarding

Do not send until the founder approves the business details and recipient. This is a prepared checklist, not a sent support request.

1. Can a software/SaaS business operated by a founder resident in Tunisia onboard as a sole trader or Tunisian-registered company?
2. Is the assessment based on the supplier's operating location, legal entity location, tax residence, beneficial-owner residence, or a combination?
3. What exact identity and business documents are required for each route?
4. Can payouts be made to a bank account held in the founder's own legal name in Tunisia? Which banks, account types and currencies are supported?
5. Is Payoneer available for this seller profile, and what exact account-name/country matching rules apply?
6. What are the minimum payout threshold, payout calendar, currency conversion spread, bank/SWIFT fees and any reserves/holds?
7. Is a company registration mandatory for the intended SaaS subscription model, or can an individual/sole trader apply?
8. What legal, privacy, refund, tax and website disclosures must appear before domain review?
9. Are there any additional restrictions for a B2B AI assistant that processes customer enquiries and drafts quotations but never sends messages autonomously?
10. Can Paddle provide written confirmation of the above before ASTRION spends money on incorporation or infrastructure?

## Draft support request (not sent)

Subject: Seller eligibility and payout confirmation for an early-stage SaaS business

Hello Paddle team,

We are preparing an early-stage B2B SaaS product for international customers, initially targeting businesses in the United States, Canada, the United Kingdom, Western Europe and Australia.

Before starting formal onboarding or incurring incorporation costs, we would like to confirm the correct seller eligibility route for our circumstances.

The founder is resident in Tunisia. We would like to understand whether Paddle can onboard the business as an individual/sole trader or whether a registered legal entity is required. Please also confirm which identity/business documents would be required and whether payouts can be made to a bank account held in the founder's legal name in Tunisia, or through Payoneer if eligible.

Could you clarify whether your assessment depends on operating location, legal entity location, tax residence, beneficial-owner residence, or a combination? We would also appreciate details of available payout currencies, thresholds, timing, FX and any country-specific fees.

The product is a B2B software assistant that helps small service businesses qualify enquiries, draft replies and prepare editable quotations. External communications and quotes remain subject to human approval.

We would appreciate written guidance on eligibility and payout feasibility before we proceed with formal setup.

Kind regards,
ASTRION

## Sources

- Paddle supplier country policy: https://www.paddle.com/help/start/intro-to-paddle/which-countries-are-supported
- Paddle account verification: https://www.paddle.com/help/start/account-verification
- Paddle business identification: https://www.paddle.com/help/start/account-verification/what-is-business-verification
- Paddle identity verification: https://www.paddle.com/help/start/account-verification/what-is-identity-verification
- Paddle domain review: https://www.paddle.com/help/start/account-verification/what-is-domain-verification
- Paddle payout schedule and methods: https://www.paddle.com/help/manage/get-paid/when-and-how-do-i-get-paid
- Paddle public pricing: https://www.paddle.com/pricing
- Stripe supported countries: https://stripe.com/global
- Stripe foreign-country account requirements: https://support.stripe.com/questions/requirements-to-open-a-stripe-account-in-another-country

## Decision and next gate

**Recommendation:** seek written Paddle eligibility and payout confirmation first; do not incorporate in the US or another country merely to access Stripe. Compare at least one alternative Merchant of Record only if Paddle cannot confirm a compliant payout path.

**Founder action required:** provide accurate business/owner details to Paddle and approve any submission. No account, company registration, subscription, payment, or provider communication has been initiated by this report.
