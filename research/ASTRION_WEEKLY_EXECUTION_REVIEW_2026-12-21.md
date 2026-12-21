# ASTRION Weekly Execution Review — 21 December 2026

**Status:** Development progress verified; commercial and production release remain blocked.  
**Review scope:** Repository, GitHub Actions, Supabase deployment metadata and read-only database policy/count checks, customer discovery, competitor/pricing evidence, payment-provider eligibility and release risks.  
**No customer contact, CRM writes, email, spending, production deployment, live payment credential creation or mainnet payment activity occurred.**

## Executive result

The backend has progressed further than several older repository documents state: the connected Supabase project is live and healthy, five migrations are applied, the API Edge Function is active at version 34, and four public application tables have RLS enabled. The latest main-branch quality workflow passed all six jobs. This is a meaningful development milestone, not commercial or production readiness.

The highest-value business blocker is unchanged: **ASTRION has no verified customer interviews, pilots, paying customers or willingness-to-pay evidence.** The United States remains the first discovery market; Canada, Western Europe and Australia remain priority comparison markets. Tunisia is not a target customer market. Product languages remain English and French.

## 1. Repository and quality evidence

- Repository: [Astrion-AGI/astrion-core](https://github.com/Astrion-AGI/astrion-core).
- Latest main-branch quality workflow checked: [run 50704796726](https://github.com/Astrion-AGI/astrion-core/actions/runs/50704796726), completed successfully on 21 December 2026.
- Six successful jobs: prototype source tests; Supabase API health/CORS and missing/invalid bearer-token smoke tests; quote calculator tests; Cassia webhook verification tests; PostgreSQL tenant-isolation tests; backend validation tests.
- E.V.O. remote browser worker PR [#26](https://github.com/Astrion-AGI/astrion-core/pull/26) remains open and unmerged. Head: `8d1a90ea040c4675901104200ae70153ba800940`. Both push and PR worker test runs passed (runs [50714830291](https://github.com/Astrion-AGI/astrion-core/actions/runs/50714830291) and [50714835445](https://github.com/Astrion-AGI/astrion-core/actions/runs/50714835445)). PR targets `feat/evo-browser-agent-local`, not `main`, so it is a stacked change dependent on that branch's review/merge path.
- The remote worker is a manual, read-only public HTTPS page inspector. Hosted Chromium smoke test has not run. Its documented DNS rebinding/time-of-check-to-use gap means it is not a hardened SSRF boundary. No login, session, form submission, outbound message, application, purchase or payment capability is included.
- A missing foreign-key index on `evo_records.created_by` was identified by the live advisor. A source migration and CI assertion were added. The first assertion implementation failed because of a malformed SQL block; it was corrected in a follow-up commit. The corrected migration and assertion passed all six jobs in [run 50753875874](https://github.com/Astrion-AGI/astrion-core/actions/runs/50753875874). The main documentation defect was stale deployment status in older backend docs; those statements have been corrected by dated addenda.

## 2. Supabase — live read-only verification

- Project `astrion-business-assistant`: `ACTIVE_HEALTHY`, PostgreSQL 17, Europe region `eu-west-1`.
- Five migrations recorded: tenant core, security hardening, foreign-key lookup indexes, E.V.O. shared core and synthetic enquiry classification.
- Edge Function `api`: ACTIVE, version 34. Gateway `verify_jwt=false` is used to allow the public health route; protected requests manually require and validate a Bearer token with Supabase Auth before database operations.
- RLS enabled on `tenants`, `memberships`, `enquiries` and `evo_records`.
- Read-only counts: 1 tenant, 1 membership, 5 enquiries (all 5 marked synthetic), 3 E.V.O. records, 1 Auth user. E.V.O. contents were not inspected. Counts do not represent customer traction.
- No secrets were retrieved or exposed. No schema or data was changed during this review.

**Remaining backend gates:** full signed-in browser E2E (signup, confirmation, login, refresh/recovery, CRUD, logout); independent review of deployed API and RLS; backup/restore; export/deletion and retention; rate limiting and abuse controls; monitoring/auditability; incident response; privacy/legal review. Do not enter real customer data.

## 3. Product and customer discovery

- Product hypothesis remains a bilingual English/French enquiry-to-quotation copilot: capture an enquiry, identify known and missing facts, draft a reply, prepare an editable quote from business-approved prices, and track a manual follow-up. Human approval remains mandatory for customer-facing messages and quotes.
- The two unvalidated US segments remain home/property services and small B2B service providers. The existing 30-business list is a manually assembled research sample, not a representative market sample, verified prospect list, customer evidence or permission to contact.
- No completed customer interviews, workflow observations, pilots, conversions or revenue were evidenced in the repository review.
- Next business decision must be based on interviews and observed workflows, not competitor prices or broad AI adoption statistics. Do not import candidate businesses into HubSpot or send outreach without explicit founder approval.

## 4. Competitor and pricing evidence

The 16 December 2026 desk snapshot records public entry prices: Jobber $29/month (annual, one user); Housecall Pro $59/month annual/$79 monthly; HoneyBook about $29/month annual; Bonsai $9/user/month annual Basic and $19 Essentials; Pipedrive $14/user/month annual Lite and $39 Growth; Smith.ai AI receptionist $50/month entry. These vendor prices and billing conditions can change and are not perfectly comparable.

ASTRION's $19/month entry and possible later $39/month tiers remain **hypotheses only**, not approved public offers or customer-validated willingness to pay. The product is much narrower than full field-service platforms; it must not claim to replace Jobber or Housecall Pro. Refresh competitor pricing immediately before any commercial price decision.

## 5. Payment-provider eligibility — fresh official-source review

The central distinction remains merchant eligibility (where ASTRION is based and can receive payouts) versus customer-country coverage (where buyers can pay).

- **Paddle:** its current supplier-country page says it supports software businesses worldwide except its listed unsupported jurisdictions; Tunisia is not on the current list. This is a positive screening signal, not account approval. Paddle payout documentation lists wire transfer and Payoneer, a $100 minimum payout threshold, and payout currencies including USD, EUR, GBP, CAD and AUD; TND is not listed. Written confirmation of a Tunisia-resident seller's exact onboarding and bank/Payoneer payout path is still required. Sources: [supplier countries](https://www.paddle.com/help/start/intro-to-paddle/which-countries-are-supported-by-paddle), [payout methods and threshold](https://www.paddle.com/help/manage/get-paid/when-and-how-do-i-get-paid), [payout currencies](https://www.paddle.com/help/manage/get-paid/can-i-be-paid-in-my-local-currency).
- **CoinGate:** its current supported-country page does not list Tunisia. Treat as not currently evidenced as an eligible merchant route; obtain written confirmation rather than assuming availability. [Supported countries](https://coingate.com/supported-countries). Its help article distinguishes merchant incorporation/operating country from customer origin: [country eligibility explanation](https://support.coingate.com/hc/en-us/articles/4402506517266-Which-countries-are-not-supported-by-CoinGate).
- **Triple-A:** official support says service is offered worldwide subject to licensing, restricted jurisdictions, business type and KYB. Its signup asks whether the applicant can commit to at least $100,000/month transaction volume, making it an unlikely early-stage fit even though Tunisia is not named in the published excluded-country list. No application or contact was made. [Availability](https://support.triple-a.io/knowledge/why-cant-i-use-triple-as-services-in-my-country), [signup requirements](https://www.triple-a.io/signup).
- **NOWPayments:** its FAQ describes global availability except jurisdictions prohibited by applicable law and places responsibility on the user to ensure local-law compliance. This is not written confirmation of a Tunisia-resident merchant account or payout route. [FAQ](https://nowpayments.io/help/about-nowpayments/about).
- **Binance Pay:** its merchant B2C restrictions page lists the USA, Canada, UK and Netherlands among unsupported countries/regions for merchant onboarding. The article is not enough to conclude every customer in those markets is blocked; do not conflate merchant-location rules with buyer restrictions. The user's Tunisia merchant eligibility and the buyer-country flow remain unresolved. [Official restrictions](https://www.binance.com/en/support/faq/detail/942c5c12e00b494e9bc3e2ab31f7da19).
- **Stripe:** a foreign-country Stripe account requires a genuine legal entity, tax ID, physical location, phone, government ID, working website and physical bank account in the account country. US accounts also have specific entity/physical-presence and tax-identity requirements. Do not use a borrowed address, nominee or paper entity to bypass this. [Foreign-country account requirements](https://support.stripe.com/questions/requirements-to-open-a-stripe-account-in-another-country?locale=en-US), [US account requirements](https://support.stripe.com/questions/requirements-for-having-a-us-stripe-account?locale=en-US).
- **Cassia:** the repository contains a testnet-only Tron Nile USDT adapter and webhook logic. It is a technical integration candidate, not a verified merchant or legal route. No live credential, wallet, mainnet transaction, provider approval or production webhook has been used.

No payment route is approved. Before accepting money, obtain provider-specific written eligibility/payout confirmation and independent advice on the founder's applicable local foreign-exchange, crypto, tax and business rules. Customer-country coverage must also be checked for each payment method.

## 6. Legal, privacy and security release risks

1. No completed customer validation or approved pilot scope.
2. Merchant-of-record/payout eligibility and founder-side legal/tax/foreign-exchange treatment are not confirmed.
3. Current Supabase deployment is a development environment; production operational controls are incomplete.
4. Browser auth session lifecycle and full user journey need end-to-end testing.
5. No tested data export/deletion, retention, backup restoration, rate limiting, abuse response or incident response.
6. Customer content sent to an AI provider would require explicit provider, retention, regional transfer and cost review; only synthetic data is authorised at this stage.
7. Website legal/support placeholders and seller disclosures must be completed and reviewed before commercial onboarding.
8. No autonomous customer communications; human review remains mandatory.

## 7. Actions completed in this review

- Rechecked GitHub repository, open PR #26 and current main quality workflow.
- Read current Supabase project metadata, migrations, table/RLS status, policy definitions and aggregate row counts only.
- Reconciled older backend documents with the live deployment state.
- Rechecked official payment-provider eligibility/payout sources and recorded unresolved distinctions.
- Added this dated report. No application data or production configuration was changed.

## Single highest-value next step

**Founder-led completion of five short, consent-based US customer interviews, split across the two candidate segments, before further niche-specific product work or paid infrastructure.** This is the only direct route to replacing the current market hypotheses with evidence. No invitations should be sent until the founder explicitly approves the outreach wording and channel.


## Additional Supabase advisor findings — 21 December 2026

A read-only Supabase advisor check returned:
- **Security warning:** leaked-password protection is disabled. This is an Auth configuration setting, not a source-code defect. It was not changed during this repository-only review. Before broader account onboarding, the founder should review and enable Supabase's leaked-password protection in the Auth password-security settings, then re-test signup and password changes. [Supabase password security](https://supabase.com/docs/guides/auth/password-security#password-strength-and-leaked-password-protection).
- **Performance info:** `public.evo_records.created_by` has no covering index for its foreign key. A new source migration `supabase/migrations/202612210001_evo_created_by_index.sql` adds it, and the PostgreSQL isolation test now asserts the index exists. This migration is committed to GitHub but has **not** been applied to the hosted Supabase project. The new CI run is pending.
- **Performance info:** two indexes are currently unused. Given the tiny development dataset, this is expected; do not remove them without workload evidence.
- **Health checks:** no current health issues were returned.

No hosted Auth settings, schema or data were changed in response to these findings.


## Competitor price-page refresh — 21 December 2026

Official vendor pages were rechecked after the original 16 December snapshot. Core entry points remain directionally stable: Jobber Core $29/month annual, Housecall Pro Basic $59 annual/$79 monthly, Pipedrive Lite $14/seat/month annual, and Smith.ai AI Receptionist Basic $50/month for 25 calls. HoneyBook's current pages show Starter around $29–$30 annual/$36 monthly, Essentials $49 annual/$59 monthly and Premium $109 annual/$129 monthly; Bonsai shows annual Basic/Essentials/Premium/Elite at $9/$19/$29/$49 per user, with higher monthly rates. Promotions and page variants exist. The detailed dated comparison and source links are appended to `research/US_PRICING_RESEARCH_AND_HYPOTHESIS_2026-12-16.md`.

This refresh does not change the commercial decision: $19/month remains unvalidated and must not be sold or published as an available plan.
