# ASTRION Competitive Landscape & Initial Segment Decision

**Research date:** 2026-12-15  
**Status:** Desk research; customer demand is not yet validated  
**Decision owner:** Founder, advised by ORCHESTRATOR and ATLAS

## Executive decision

Do not enter the broad CRM market and do not attempt to replace mature field-service platforms.

**Provisional beachhead to validate:** owner-led, project-based micro service businesses (approximately 1–10 people) such as small IT consultancies, design studios, marketing providers, and independent professional service firms that receive enquiries and prepare custom quotations.

This is a hypothesis, not a final market decision. The segment should be selected only after customer interviews and observed workflows.

The proposed wedge is a focused **enquiry-to-quote assistant**:
1. Turn an incoming email or pasted enquiry into a structured brief.
2. Separate customer-stated facts from unknowns and suggested interpretations.
3. Identify missing scope information and draft clarification questions.
4. Draft an editable response in English or French.
5. Prepare a quotation draft from the business's own approved service catalogue and prices.
6. Remind the owner to follow up, with human approval before any external communication.

The product should complement existing email and business tools rather than claim to be a complete CRM, accounting system, dispatch platform, or autonomous sales agent.

## Competitor snapshot

Public vendor pages reviewed on 2026-12-15. Prices are indicative published USD prices and can vary by billing term, region, promotions, taxes, and plan limits.

| Competitor | Core audience / strength | Published entry point observed | Strategic implication |
|---|---|---:|---|
| Jobber | Home-service operations: scheduling, quotes, invoices, payments, and follow-up automation | Core $29/month billed annually for one user; Connect $99/month billed annually | Strong vertical incumbent. Quote follow-ups and wider automation are plan-gated. Avoid competing on full field-service management. |
| Housecall Pro | Home-service businesses needing booking, dispatch, estimates, invoicing, payments and price books | Basic $59/month billed annually for one user | Deep operational product with dispatch and payment workflows. Too broad for ASTRION's first MVP. |
| HubSpot CRM | General small-business CRM, contact/deal pipelines and Breeze assistant | Free for up to 2 users; Starter shown from $15/seat/month on the product page | Free tier creates a high switching barrier for basic CRM. ASTRION must solve a narrower workflow better, not merely store contacts. |
| Zoho CRM | Broad CRM, workflows, follow-up reminders, mobile apps and multilingual support | Free edition for up to 3 users; Standard shown at $14/user/month billed annually | Strong low-cost and multilingual alternative, including Arabic and French. Generic CRM functionality is not defensible differentiation. |
| Pipedrive | Sales pipeline, email automation, follow-up sequences, AI email tools and quote/proposal features | Lite $14/seat/month and Growth $39/seat/month, billed annually | Direct competitor for structured sales follow-up. ASTRION needs a more specific intake-to-scope-to-quote experience. |

### Evidence and official product sources

- Jobber pricing: https://www.getjobber.com/pricing/
- Jobber automation availability and quote follow-ups: https://help.getjobber.com/en/articles/automations/
- Jobber quote approvals and follow-ups: https://help.getjobber.com/en/articles/quote-approvals/
- Housecall Pro pricing and features: https://www.housecallpro.com/pricing/
- HubSpot CRM plans: https://www.hubspot.com/Products/crm
- Zoho CRM pricing and free edition: https://www.zoho.com/crm/zohocrm-pricing.html
- Pipedrive pricing: https://www.pipedrive.com/en/pricing

## Segment assessment

### 1. Home and property services

**Advantages**
- Quotes, response speed, and follow-up are commercially important.
- Workflows can be repeated and measured.
- Clear business outcomes: faster quote turnaround and fewer forgotten follow-ups.

**Disadvantages**
- Jobber and Housecall Pro already combine quoting with scheduling, dispatch, invoicing, payments, and automations.
- A credible product would quickly need job scheduling, technician workflows, service catalogues, mobile-first field operations, and payment integrations.
- Competing feature-for-feature would exceed the initial team's likely resources.

**Decision:** Do not choose as the first beachhead unless interviews reveal a narrow underserved workflow that incumbents handle poorly.

### 2. Project-based micro B2B services

Examples: small IT support/consulting firms, design studios, marketing agencies, and independent professional service providers.

**Advantages**
- Enquiries often need clarification before a useful quote can be produced.
- Quotes are frequently customized around scope, deliverables, assumptions, and timelines.
- The proposed product can begin with a small workflow without building dispatch, route planning, inventory, or payment infrastructure.
- English/French drafting may help teams serving clients across language boundaries.

**Disadvantages**
- HubSpot, Zoho, and Pipedrive already offer contact management, pipelines, reminders, automation, and some AI features.
- Some firms already use proposals, project-management tools, templates, or their own CRM.
- Willingness to pay for a separate tool is unknown.

**Decision:** Best initial hypothesis to validate, not yet proven.

### 3. Very small local businesses relying on messaging apps

**Advantages**
- Potentially fragmented enquiry handling and manual follow-up.
- Simple mobile workflows could be valuable.

**Disadvantages**
- Messaging-platform integrations, local payment availability, language coverage, support, and jurisdiction-specific tax requirements create complexity.
- An international product must not assume that one country's messaging or payment workflow generalizes globally.

**Decision:** Keep as a research track, not the first build target.

## Differentiation that could be defensible

Do not market ASTRION as “another AI CRM.” AI drafting, reminders, contact records, and pipelines are already common.

Test whether customers value this narrower promise:

**“From an unstructured customer request to a clear, reviewed scope and quotation draft in minutes — in the customer's language.”**

Potential differentiators to test:
- Strong English/French workflow, with a path to additional languages only when supported well.
- Clear evidence labels: customer-stated facts, missing information, and AI suggestions.
- Business-controlled service catalogue, prices, assumptions, and quote templates.
- Simple intake from pasted text or email, without forcing a full CRM migration.
- Human approval for every quote and external message.
- Low-friction setup for owner-operated businesses.

These are product hypotheses, not claims of superiority.

## Customer discovery plan

Conduct 10–15 interviews across at least two candidate groups before committing to a segment:
- 6–8 project-based B2B service providers.
- 4–7 home/property service businesses as a comparison group.

Ask about actual recent behaviour, not hypothetical enthusiasm:
1. Show me the last enquiry that was difficult to answer.
2. What information did you need before quoting?
3. How did you prepare the quote and how long did it take?
4. How do you track unanswered enquiries and open quotes?
5. What tools do you already pay for?
6. What happens when a lead is missed or a quote is delayed?
7. May we observe a redacted example workflow?
8. What would make a new tool worth adopting, and what would stop you?

Record anonymized evidence, frequency, current workaround, measurable cost, current spend, and willingness to test a pilot. Do not collect unnecessary personal or customer data.

## Go / no-go gates

Proceed with the project-based B2B segment only if discovery shows:
- The same painful enquiry-to-scope-to-quote problem appears repeatedly.
- Existing tools leave a meaningful gap, rather than users simply not knowing how to configure them.
- Several businesses agree to test a supervised prototype with synthetic or redacted data.
- At least three credible pilot candidates emerge.
- A plausible price can cover support, hosting, and AI usage while remaining affordable.

If those conditions are not met, revise the segment or product before adding backend complexity.

## Product implications for the current MVP

Keep the existing prototype as a learning artefact. Before backend implementation:
- Validate the intake-to-quote workflow with real, consented, redacted examples.
- Prioritize missing-scope detection and quote-draft quality over broad CRM features.
- Keep deterministic arithmetic separate from AI-generated wording.
- Require human review; never invent prices, deadlines, availability, or tax rules.
- Test whether customers want a standalone workspace or an assistant integrated into tools they already use.

## Research limitations

This is desk research based primarily on public vendor product and pricing pages. It does not establish market size, customer demand, competitor satisfaction, local market access, conversion rates, or achievable pricing. Pricing is a snapshot and must be rechecked before commercial decisions. No customer interviews have been represented as completed.
