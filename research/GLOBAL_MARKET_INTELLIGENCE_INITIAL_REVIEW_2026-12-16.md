# ASTRION — Global Market Intelligence: Initial Evidence Review

**Date:** 16 December 2026  
**Status:** Desk research only; not customer validation, legal advice, payment-provider approval, or a final market selection.  
**Scope:** United States, Canada, UK, Western Europe, Australia; initial product hypothesis is the bilingual enquiry-to-quote assistant for small service businesses.  
**Geographic constraint:** Tunisia is excluded as a target customer market. Founder-side payment/legal feasibility is a separate operational workstream.

## Executive assessment

1. The United States remains the provisional first customer-discovery market because ASTRION has chosen it as the initial commercial hypothesis and it offers a large software-buying environment. This desk review does **not** establish that it is the best niche or prove demand.
2. The UK and selected Western European markets show strong official signals of business AI adoption. Canada has a useful English/French fit. Australia remains attractive for English-language expansion, but the latest comparable OECD small-business AI figure surfaced in this review is older (2022), so it needs refreshed national evidence.
3. The most important launch blocker is not customer geography: it is ASTRION's own compliant merchant onboarding and payout path. Customer payment methods and founder/company ability to receive funds must be investigated separately.
4. Do not select home/property services or B2B professional services yet. The evidence currently supports testing both; it does not support a winner.
5. The product should remain narrowly focused on enquiry qualification, reply drafting, quote preparation and follow-up—not a generic chatbot or full CRM replacement.

## Evidence table

| Market | Evidence found | What it suggests | Limitations |
|---|---|---|---|
| United States | OECD's 2025 SME AI report uses US Census Business Trends and Outlook Survey data; its cross-country appendix shows US business AI adoption at 9.1% for 2025 in the reported series. | Large target market, but SME AI adoption figures in the source are not directly comparable across countries. | US series uses a different national source and definitions; the reported aggregate is not evidence of our product demand. |
| Canada | OECD appendix reports 12.2% for 2025 in its Canada series, with underlying reference to Q2 2025. | Worth testing, especially for English/French positioning. | Survey definitions and timing differ from US; no direct willingness-to-pay evidence. |
| United Kingdom | UK Government's 2026 AI Adoption Survey reports 32% of businesses using at least one AI technology, up from 16% in 2025. | Strong current digital/AI readiness signal; service and administrative workflows are relevant. | Broader business measure, not restricted to our target microbusiness niche. |
| Western Europe | Eurostat reports 63% of EU enterprises used AI or specified advanced cloud/data technologies in 2025; OECD country tables show substantial variation. | Treat Europe as country-by-country, not one homogeneous market. France and Germany need specific niche and language research. | Eurostat's 63% combines multiple technologies and must not be described as AI-only. |
| Australia | OECD's 2026 statistical annex includes Australian cloud adoption data from 2022; its AI adoption table also shows 2022 data. | Remains a candidate market, but this review lacks a sufficiently fresh comparable Australian SME AI indicator. | Data vintage is too old for a current ranking. Refresh using Australian Bureau of Statistics or other official current sources. |

### Source notes

- OECD, *AI adoption by small and medium-sized enterprises* (2025), including country data-source notes and methodological comparability warning: https://www.oecd.org/content/dam/oecd/en/publications/reports/2025/12/ai-adoption-by-small-and-medium-sized-enterprises_9c48eae6/426399c1-en.pdf
- UK Government, *AI adoption survey 2026 — executive summary*: https://www.gov.uk/government/publications/ai-adoption-survey-2026/ai-adoption-survey-report-2026-executive-summary
- Eurostat, *Towards Digital Decade targets for Europe*: https://ec.europa.eu/eurostat/statistics-explained/index.php?stable=1&title=Towards_Digital_Decade_targets_for_Europe
- OECD, *Digital Economy and Society Outlook 2026 — statistical annex*: https://www.oecd.org/en/publications/oecd-digital-economy-and-society-outlook-2026_022ed474-en/full-report/statistical-annex_724af8f8.html
- UK Government, *Longitudinal Small Business Survey 2025*: https://www.gov.uk/government/statistics/small-business-survey-2025-businesses-with-employees/longitudinal-small-business-survey-2025-businesses-with-1-to-249-employees

## Payment feasibility — high-priority blocker

### Stripe

Stripe's official global availability list includes the United States, Canada, United Kingdom, Australia and several European countries. It does not list Tunisia as a directly supported Stripe account country.

Stripe's official guidance says opening an account in a country different from the primary business country requires genuine local arrangements, including a legal entity, tax ID, physical location, phone number, government ID and physical bank account in that country (subject to stated exceptions).

Implication: do not assume that targeting US customers gives ASTRION access to a US Stripe account. Do not use borrowed addresses, nominees, false residency, or circumvention.

Official sources:
- https://stripe.com/global
- https://support.stripe.com/questions/requirements-to-open-a-stripe-account-in-another-country

### Paddle

Paddle's official supplier policy says it supports software businesses worldwide except the countries and regions on its unsupported list. Tunisia is not named in the current published unsupported list reviewed for this memo.

This is a promising lead to investigate, not a guarantee of approval. Before relying on it, obtain direct confirmation of:
- eligibility for the actual ASTRION legal/business setup and beneficial owner;
- accepted verification and tax documents;
- available payout methods to an account ASTRION can lawfully use;
- payout currency, timing, fees, FX and reserves;
- refund, chargeback and account-review rules;
- treatment of SaaS subscriptions and applicable tax obligations.

Official sources:
- https://www.paddle.com/help/start/intro-to-paddle/which-countries-are-supported-by-paddle
- https://developer.paddle.com/concepts/sell/supported-countries-locales/

**Payment decision:** keep Paddle as the first provider to investigate with written confirmation; keep other compliant merchant-of-record providers as alternatives. Do not incorporate abroad or pay for a company-formation package merely to access a processor before the full cost, tax and compliance case is assessed.

## Product/niche implications

### Candidate A — Home and property services

Potential workflow pain:
- repeated inbound enquiries;
- missing job details, photos, location, urgency and access information;
- time-consuming estimates and follow-ups;
- owner/operator interruptions while on jobs.

Risks:
- established vertical software competitors;
- quotes may require site visits, complex labour/material pricing or scheduling;
- integrations and workflow expectations may be niche-specific.

### Candidate B — Small B2B service providers

Potential workflow pain:
- lead qualification and discovery questions;
- proposal and scope drafting;
- repeated follow-up;
- handling multiple prospects across email and forms.

Risks:
- many already use general-purpose AI, CRM and proposal tools;
- differentiation may be weak unless the assistant captures a specific repeatable workflow;
- service types vary widely.

**Current conclusion:** neither candidate wins. Interview evidence must identify which workflow is frequent, costly, standardisable and worth paying to improve.

## Provisional country × niche research scorecard

Do not assign numerical scores yet. Evidence is insufficient to make a defensible ranking. QUANT should use the following weights once country/segment-specific data is collected:

| Dimension | Weight |
|---|---:|
| Pain frequency and severity | 20% |
| Demonstrated willingness/ability to pay | 20% |
| Reachable target customers | 15% |
| Compliant payment and payout feasibility | 15% |
| Customer acquisition economics | 10% |
| Competitive gap | 10% |
| Product/language fit | 5% |
| Legal and operating feasibility | 5% |

Run sensitivity analysis; show score ranges and evidence confidence. Never convert missing evidence into an arbitrary score.

## Next execution plan

### Workstream 1 — Payments verification
1. Prepare an accurate ASTRION business profile and founder/business facts required by providers.
2. Ask Paddle support directly for eligibility and payout method confirmation for the actual business setup.
3. Obtain written answers; save evidence and date.
4. Compare at least two compliant alternatives.
5. LEDGER produces a full cost and compliance comparison before any company formation or subscription spend.

### Workstream 2 — US customer discovery
1. Build 30 sourced US business candidates: 15 home/property services and 15 B2B service providers.
2. Prioritise businesses with visible enquiry/quote workflows and owner/manager contact routes.
3. Do not send outreach until founder approval.
4. Conduct 10–15 interviews and observe at least three redacted workflows with consent.
5. Select, revise or reject the niche based on evidence.

### Workstream 3 — Product readiness
1. Run a complete browser/mobile QA pass on the current prototype.
2. Test quote arithmetic boundaries, currency formatting, language parity, safe rendering and accessibility.
3. Produce a demo script with a clear simulated-AI disclosure.
4. Fix release-blocking defects only; avoid feature expansion before interviews.

### Workstream 4 — Commercial model
1. Model three pricing hypotheses after interview evidence.
2. Calculate AI cost, payment fees, FX, support, refunds and gross margin.
3. Estimate customer acquisition using test data, not generic industry averages.
4. No paid marketing or subscriptions without founder approval.

## Release blockers and non-negotiables

- No customer outreach or marketing campaigns without founder approval.
- No real customer personal data in the static prototype.
- No production AI API key in browser code or Git.
- No paid customer pilot until compliant merchant onboarding/payout route and legal/tax implications are checked.
- No public claims of customer traction, AI performance, time savings or revenue without measured evidence.
- No autonomous external messages or quotations.
- No decision to form a foreign company solely to bypass payment-provider restrictions.

## Confidence and status

- International market is the strategic direction: **Founder decision**.
- US-first discovery: **Provisional founder-approved direction; commercial hypothesis**.
- UK/Europe AI readiness signals: **Fact, with source-specific definitions**.
- Paddle as a possible seller route: **Research lead, not verified eligibility or payout approval**.
- Best niche: **Unknown; requires interviews**.
- Product-market fit, willingness to pay, CAC, pricing and revenue: **Unknown; not validated**.

**ORCHESTRATOR recommendation:** advance payments verification and US customer discovery in parallel. Do not spend on incorporation, production infrastructure or paid acquisition until those two workstreams produce evidence.
