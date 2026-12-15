# ASTRION Business Assistant — MVP Specification

**Version:** 0.1  
**Status:** Prototype direction; customer validation pending  
**Languages:** English and French  
**Product promise:** Turn incoming customer enquiries into organized, qualified opportunities and ready-to-review quotations and follow-ups.

## 1. Initial customer hypothesis

Start with small, quote-driven service businesses (owner-operated or teams of roughly 1–10 people) that receive repeated enquiries and prepare estimates manually.

Candidate niches to compare:
- Home and property services (repair, maintenance, cleaning)
- Small B2B service providers (design, marketing, IT and consulting)

This is a hypothesis, not a proven market choice. Select the first niche only after customer interviews and workflow observations.

## 2. Core user problem

Enquiries arrive through fragmented channels. Owners respond late, ask the same qualification questions repeatedly, forget follow-ups, and spend time preparing estimates. A missed or poorly handled enquiry can become a lost sale.

## 3. MVP workflow

1. **Capture:** User enters or pastes an enquiry into the dashboard.
2. **Understand:** System extracts customer need, service, location, timing, budget (if stated), and missing information.
3. **Qualify:** System labels the opportunity and explains why; unknown fields remain unknown.
4. **Respond:** System drafts a reply in English or French, matching the selected language.
5. **Quote:** User creates or edits a quotation from a controlled template and manually verified prices.
6. **Follow up:** System drafts a reminder based on the user's chosen date.
7. **Approve:** Human reviews and explicitly approves every external message or quotation. MVP does not send messages automatically.

## 4. Required screens
- Overview dashboard: enquiry count, pipeline stages, follow-ups due.
- Enquiry inbox: list, search, status, and details.
- Enquiry workspace: extracted fields, qualification rationale, missing questions.
- Reply composer: language selector, editable AI/simulated draft, copy action.
- Quote builder: line items, quantities, unit prices, taxes configurable by the business, totals, terms, draft/approved status.
- Settings: business profile, service catalogue, language, currency and approval preferences.

## 5. MVP functional requirements
- English/French interface and draft generation.
- Create, edit, view, and update enquiries.
- Qualification status: New, Needs information, Qualified, Quoted, Won, Lost.
- Clear distinction between customer-provided facts and inferred suggestions.
- Editable response drafts; no external sending.
- Quote calculations must be deterministic and tested.
- Follow-up date and status tracking.
- Sample/demo data clearly labelled as sample.
- Responsive layout for mobile and desktop.

## 6. Non-functional requirements
- No secrets or API keys in browser code or Git.
- Authentication and tenant isolation required before real customer data is stored.
- Server-side authorization on every protected operation.
- Minimize collected personal data and provide deletion/export process before public launch.
- Log important actions without logging unnecessary sensitive message content.
- Accessible keyboard navigation, readable contrast, and clear error states.
- AI outputs are suggestions, not verified facts or professional advice.

## 7. AI integration policy
**Prototype:** deterministic/simulated extraction and response templates; clearly disclose simulation.
**Later:** server-side model API, structured output validation, prompt-injection defenses, rate limits, usage caps, monitoring, and fallback behaviour.
Never expose provider keys in frontend code. Do not enable autonomous customer communication in the first release.

## 8. Success metrics for validation
- Time to process one enquiry.
- Percentage of enquiries with all required qualification fields.
- Time to prepare a quote.
- Follow-up completion rate.
- User-rated usefulness of drafts.
- Willingness to pay after a hands-on trial.

Do not claim improvements until measured with real users.

## 9. MVP acceptance criteria
- A new enquiry can be created and moved through all pipeline statuses.
- Missing information is surfaced rather than invented.
- English and French drafts are editable and copyable.
- Quote totals match independently checked calculations.
- Follow-up dates persist within the prototype session (persistent storage is a later backend requirement).
- No message can be sent externally from the MVP.
- Sample data and simulated AI are visibly labelled.
- Core flows work on a phone-sized screen.

## 10. Explicitly out of scope for v0.1
- Autonomous WhatsApp, email, or social messaging.
- Payment collection, invoicing compliance, accounting, and tax calculations.
- Complex CRM automation and enterprise integrations.
- Voice calls and omnichannel ticketing.
- Multi-agent autonomy in customer-facing workflows.

## 11. Main risks
- Generic chatbot market is crowded; differentiation must be quote-to-close workflow.
- Broad SMB targeting makes messaging and product design unfocused.
- Poor extraction or invented details can damage trust.
- AI usage costs can exceed revenue if not capped.
- Privacy and tenant isolation are release blockers, not optional enhancements.
