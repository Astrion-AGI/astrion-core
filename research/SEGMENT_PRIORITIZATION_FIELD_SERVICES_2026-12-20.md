# ASTRION Segment Prioritization Memo — 20 December 2026

## Decision

**Lead validation segment: small home and field-service businesses** (for example, HVAC, plumbing, electrical, cleaning, maintenance and repair firms with roughly 5–50 staff).

**Problem hypothesis:** prevent inbound service enquiries and identified job opportunities from being lost between first contact, clarification, quote creation and follow-up.

This is a research prioritization, not proof of demand or a final market choice. No customer interviews or paid-pilot commitments have yet been obtained.

## Why this segment ranks first

1. **Pain is close to revenue.** BuildOps' September 2026 survey of 76 commercial contractors reports that 37.5% identified field issues never becoming quotes and 29.2% identified quotes not being followed up. The survey is small and vendor-produced, so treat it as a directional signal, not a population estimate.
2. **Customer-facing service failures are measurable.** The 2026 Future of Field Service report lists delayed response times (71%) and lack of communication/updates (61%) among the leading drivers of customer dissatisfaction in its respondent sample.
3. **Administrative burden is documented.** Salesforce's 2025 State of Service reports mobile workers estimate 18% of working hours are spent on administrative tasks, more than seven hours in a standard week.
4. **AI readiness is emerging, not saturated.** EverCommerce's 2025 service-small-business survey says around 20% use AI regularly or as a core component, while 55% are curious or have experimented. This creates a possible implementation gap, but also means onboarding and trust matter.
5. **The workflow can start narrowly.** ASTRION can initially support intake, classification, missing-information prompts, draft replies, quote preparation and follow-up reminders without autonomously sending messages, making pricing decisions or replacing existing field-service software.

## Comparative shortlist

| Segment | Evidence of pain / opportunity | ASTRION fit | Main risk | Priority |
|---|---|---|---|---|
| Home / field services | Contractor survey identifies quote leakage; service research identifies response/communication failures and admin burden | Strong: enquiry-to-quote workflow is concrete and repeatable | Existing FSM/CRM tools; integrations; field-specific complexity | **1 — validate first** |
| Small B2B agencies / specialist service firms | SMB surveys show customer engagement, marketing and sales are active AI use cases; BCG reports specialized GenAI adoption in professional services remains below 40% | Good: enquiry qualification, proposal drafting and follow-up | Crowded market; many firms already use CRM, email and general AI tools | **2 — compare during interviews** |
| Product/design/fabrication shops | Manufacturing is included in SMB AI adoption research; technical documentation and quote preparation align with the founder's design/CAD background | Good founder credibility and workflow familiarity | More varied quoting logic, drawings/specification handling and risk of drifting into regulated engineering | **3 — retain as a focused alternative** |

## Evidence and interpretation

- **BuildOps, 10 Sep 2026:** survey of 76 commercial contractors; 37.5% cited field issues not becoming quotes and 29.2% cited quotes not being followed up. Vendor-produced, small sample. https://buildops.com/resources/only-14-of-contractors-are-confident-they-catch-every-dollar-owed
- **Future of Field Service, 2026 report:** reports delayed response times (71%) and lack of communication/updates (61%) as top dissatisfaction drivers in its survey. https://www.futureoffieldservice.com/wp-content/uploads/2026/03/Future-of-Field-Service-Stand-Out-Service-Trends-report-2026.pdf
- **Salesforce, State of Service 7th edition (2025):** mobile workers estimate 18% of work time is spent on administrative tasks. https://www.salesforce.com/en-ca/wp-content/uploads/sites/8/documents/PDF/salesforce-state-of-service-7th-edition-2025-ca.pdf
- **EverCommerce, 2025 Service Small Business Insights Survey:** around 20% of home/field service respondents reported regular/core AI use and 55% curiosity or experimentation. https://www.evercommerce.com/news/2025-service-small-business-insights-survey-report/
- **BCG, 28 Apr 2025:** specialized GenAI use among legal, tax/accounting and financial professionals was below 40%; this is a narrower professional-services sample, not all agencies. https://www.bcg.com/publications/2025/gen-ai-in-professional-services
- **American Express, 22 Oct 2025:** survey of over 1,000 small businesses; 66% reported using AI. Broad SMB signal, not segment-specific willingness to pay. https://www.americanexpress.com/en-us/newsroom/articles/amex-for-business/new-american-express-small-business-study-reveals-accelerating-a.html

## What this does NOT establish

- No reliable segment-specific market size has been calculated.
- Survey percentages are not directly comparable: populations, question wording and sample sizes differ.
- AI adoption does not prove willingness to pay for ASTRION.
- Vendor-sponsored research may have selection and framing bias.
- The proposed workflow's value, urgency, budget owner and integration requirements remain unverified.

## Next validation experiment

Interview five owner-operators or operations managers in the lead segment, without pitching a solution first. Ask them to walk through their last five enquiries and quotes. Record:
- enquiries received per week and channels;
- median time to first response;
- proportion requiring clarification;
- time from enquiry to quote;
- quotes awaiting follow-up and follow-up cadence;
- examples of lost or delayed jobs and estimated value;
- current software and manual workarounds;
- what they already pay for CRM, scheduling, answering or automation;
- who approves a pilot and what outcome would justify paying.

**Pass gate:** at least three of five independently describe the same frequent workflow failure; at least two quantify its cost or time impact; at least one decision-maker discusses a paid pilot or gives a credible price range. Otherwise, revisit the segment/problem rather than building more features.

## Product boundary for a first pilot

- Human-reviewed intake summaries and classification.
- Missing-information checklist and draft clarification replies.
- Draft quote assembly from customer-approved price lists/templates.
- Follow-up queue and reminders; no automatic sending.
- Audit trail, tenant isolation and clear human approval.
- No autonomous commitments, technical diagnosis, regulated advice or payment handling in the first pilot.

## Immediate status

No prospects have been contacted. No customer data has been collected. No spending, paid APIs, live AI calls or outbound messages are authorized by this memo.