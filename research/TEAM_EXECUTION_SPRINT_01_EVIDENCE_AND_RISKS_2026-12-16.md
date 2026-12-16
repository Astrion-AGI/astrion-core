# ASTRION Cross-Functional Research Sprint 01 — Evidence, Risks and Next Tests
**Date:** 16 December 2026  
**Coordinator:** ORCHESTRATOR  
**Scope:** First desk-research tranche under issue #12. This is not a final niche selection and no customer validation has occurred.

## Executive readout

The first evidence tranche supports a real commercial problem category: many firms are adopting AI, but struggle to integrate it into actual operations. The opportunity is not “sell AI” generically; it is to remove one costly workflow bottleneck with measurable results.

Three early signals deserve further testing:
1. **Workflow integration and process redesign:** the 2026 Federal Reserve Report on Employer Firms says 46% of employer firms use AI; among adopters, 44% report partial integration but only 7% full integration. AI users cite accuracy (46%) and adapting tools to business needs (43%) as leading challenges. This suggests implementation/QA gaps, but not yet willingness to buy from ASTRION.
2. **Cash-flow and invoice operations:** a 2026 survey of 1,014 US SMB financial decision-makers found delayed customer payments (29%), manual data entry/admin (24%), and disconnected software platforms (22%) among reported cash-flow/invoicing/payment pain points. This is a credible workflow lead, not proof that AI is the right solution.
3. **SMB AI implementation barriers:** the OECD 2026 D4SME survey of 2,000+ SMEs across 12 OECD countries reports uneven operational integration, with time constraints, maintenance costs and skills gaps limiting targeted and secure implementation. The sample is non-representative and should be used as qualitative/market-structure evidence, not a population estimate.

## Cross-functional workstream findings

### ATLAS — Opportunity discovery
Initial workflow leads to compare, not rank conclusively:
- AI workflow integration, QA and exception handling for SMBs already using several tools.
- Accounts receivable: payment reminders, reconciliation and dispute/exception routing.
- Accounts payable: invoice intake, approval preparation and vendor query handling.
- IT/MSP service desk: ticket classification, knowledge retrieval, client reporting and quality checks.
- Professional-service proposals and client reporting: source-data collection, proposal assembly and follow-up.
- Education provider enrolment and learner-support administration.
- Wholesale/manufacturing quote and order-document processing.
- E-commerce returns triage, catalogue maintenance and support quality.
- Property-management maintenance-request triage and vendor coordination.
- Recruitment administration and scheduling (subject to bias/employment-law gates).

A full 15–20 workflow longlist and 20–30 public-company prospect table remain outstanding. No company is yet labelled a verified ASTRION prospect or confirmed payer.

### QUANT — Statistical discipline
The available datasets use different populations and definitions. Do not pool them into a single “AI adoption” figure:
- Federal Reserve employer-firm survey: 46% AI use among employer firms; different sample and question from official adoption surveys.
- UK Government 2026 survey: 32% of businesses used at least one AI technology, up from 16% in 2025; 47% of businesses able to estimate AI expenditure reported no AI expenditure in 2025.
- Intuit platform administrative sample: sector-level share paying for dedicated AI tools; useful for paid-spend signals, but restricted to Intuit customers and its payment definition.
- OECD D4SME: 2,000+ SMEs in 12 countries, explicitly non-representative.

No regression or calibrated conversion probability is justified yet. The prospect-level dataset must capture source, observation date, country, firm-size band, sector, workflow pain evidence, AI spend evidence grade, buyer role, channel reachability and later funnel outcomes.

### SOCIOMETRICS — Country and sector readiness
The first pass favours continued investigation of US, UK, Canada, Australia and selected Western Europe, consistent with the mandate. Digital adoption alone is not sufficient to choose a country. The next comparison must include reachable business counts, wage/time economics, language, competition, buying friction and payment route.

### PAYFLOW — Critical early risk
- Stripe's official global availability list does not include Tunisia. Stripe also says opening an account in another country requires a genuine legal entity, tax ID, physical location, phone, identity documents and a physical bank account in that country. A foreign-company workaround must not be assumed or simulated.
- Paddle's official seller page says it supports software businesses worldwide except its listed unsupported countries; Tunisia is not on that list. This is only a preliminary eligibility signal: Paddle performs verification and may request further information. It is a software merchant-of-record service, so suitability for a productized human-delivered implementation service is not established.
- Lemon Squeezy's official supported-country page lists Tunisia, but seller approval, payout method, fees, current new-seller onboarding and suitability for the eventual offer still require direct verification.
- Therefore, **merchant/payment feasibility remains an unresolved hard gate**, not a solved issue. No account creation, onboarding, payment test or transaction was attempted.

### GROWTHLAB — Acquisition
Use two matched/stratified cohorts once a niche is selected:
A. public evidence of paid AI/automation expenditure;
B. high-pain businesses with no public evidence of AI spend.
Hold offer, price, channel and effort constant. Compare pain confirmation, buyer access, meeting, proposal, paid pilot and time-to-payment. Public contact discovery is permitted; sending messages is not authorised.

### LEDGER — Unit economics
Do not price from generic SaaS benchmarks. For each finalist calculate:
- setup and delivery hours;
- ongoing support hours;
- AI/API and integration costs;
- acquisition time/cost;
- payment/FX fees and failed-payment risk;
- contribution per pilot and recurring customer;
- number of customers required to reach USD 500–1,000 monthly contribution.
Founder time is an economic cost even if no salary is initially paid.

### FORGE — Delivery feasibility
The most plausible 7–14 day first offers may be concierge/productized services using existing tools and human approval, rather than a new SaaS build. This remains a hypothesis until a workflow is selected and scoped. Do not expand the Business Assistant merely because it already exists.

### SENTINEL — Risk gates
Avoid initial offers requiring medical/clinical decisions, regulated financial advice, autonomous employment decisions, custody/payment handling or sensitive personal data. Prefer administrative workflows with synthetic-data demos, least-privilege access, human review, auditable outputs and a clear rollback path.

## Problems and risks identified now

| Severity | Finding | Consequence | Required response |
|---|---|---|---|
| Critical | Tunisia merchant onboarding and payouts not yet proven | ASTRION could win a customer but be unable to collect | Verify an approved legal route and provider fit before choosing a payment-dependent model |
| High | AI adoption and AI spending are often conflated | Market sizing and prospect qualification become misleading | Keep usage, verified paid spend, workflow pain and ASTRION-specific WTP as separate fields |
| High | Broad “AI automation agency” positioning is crowded and vague | Weak differentiation and low buyer trust | Sell one measurable workflow outcome, not AI capability |
| High | Public company signals rarely prove a live budget or unsolved pain | Prospect lists may look stronger than they are | Label evidence grades; validate with buyer interviews only after founder approval |
| High | Service/MoR platform mismatch | A software-oriented merchant of record may not accept human-delivered services | Compare compliant invoicing/payment rails for services separately from SaaS checkout |
| Medium | Survey samples are not directly comparable | False rankings and false precision | Preserve denominators, sampling frames, dates and confidence limitations |
| Medium | Some workflows involve regulated/sensitive data | Compliance and liability may erase margins | Exclude or defer high-risk use cases in first wedge |

## Evidence register

1. US Federal Reserve, 2026 Report on Employer Firms: https://www.fedsmallbusiness.org/2026-report-on-employer-firms
   - Employer firms; 46% report AI use. Among AI users: 44% partial integration, 7% full integration; top challenges accuracy (46%) and adapting tools to business needs (43%). Self-reported survey evidence, not causal.
2. Fiserv / Datos Insights, 2026 SMB survey PDF: https://www.fiserv.com/content/dam/fiserv-ent/final-files/digital-graphics/fiserv-com-graphics/smb-2026-datos-survey-results.pdf
   - 1,014 US SMB financial decision-makers; delayed customer payments 29%, manual data entry/admin 24%, disconnected software platforms 22%. Multi-select question; survey-reported pain.
3. OECD, 2026 D4SME Survey: https://doi.org/10.1787/bf5a9816-en
   - Over 2,000 SMEs in 12 OECD countries; non-representative sample; integration remains uneven, with time, maintenance and skills barriers.
4. UK Government, AI Adoption Survey 2026: https://www.gov.uk/government/publications/ai-adoption-survey-2026/ai-adoption-survey-report-2026-executive-summary
   - 32% of UK businesses used AI in 2026 vs 16% in 2025; 47% of businesses able to estimate expenditure reported no AI expenditure in 2025.
5. Intuit, 2026 AI Impact Report: https://digitalasset.intuit.com/render/content/dam/intuit/sbseg/en_us/Blog/Downloadable-assset/2026-ai-impact-report.pdf
   - Platform sample of US/Canada/UK SMBs; dedicated AI payment rates vary by sector. Selection and platform coverage caveats apply.
6. Stripe, global availability: https://stripe.com/global
7. Stripe, requirements for an account in another country: https://support.stripe.com/questions/requirements-to-open-a-stripe-account-in-another-country
8. Paddle, supported seller countries: https://www.paddle.com/help/start/intro-to-paddle/which-countries-are-supported
9. Paddle, identity verification: https://www.paddle.com/help/start/account-verification/what-is-identity-verification
10. Lemon Squeezy, supported countries: https://docs.lemonsqueezy.com/help/getting-started/supported-countries

## Next execution sequence

1. Build the 15–20 workflow longlist across all mandated sectors and screen it against pain, budget, reachability, competition, 7–14 day delivery and risk.
2. Build a country × sector × firm-size evidence matrix with harmonised definitions and explicit missingness.
3. Create a public-evidence prospect sample across the top 2–3 workflows, including AI-spend cohort and high-pain control cohort; no contact details in public GitHub.
4. Investigate merchant eligibility, payout, service-vs-software acceptance and legal invoicing routes from official provider sources; no onboarding or tests.
5. Model service/SaaS/hybrid unit economics and identify the smallest measurable paid pilot.
6. Present a provisional primary and backup niche only after those gates are assessed.
7. Seek founder approval before any outreach or external commitment.

## Status
- Completed: first cross-functional desk-research tranche; early evidence and material risks recorded.
- Not completed: 15–20 scored workflow opportunities, 20–30 qualified company candidates, bottom-up TAM/SAM/SOM, fully checked payment route, unit economics, final niche choice.
- No interviews, outreach, paid pilot, customer validation or payment tests have occurred.
