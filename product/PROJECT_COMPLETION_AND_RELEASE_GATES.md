# ASTRION — Project Completion and Release-Gate Register

**Status:** Active execution register  
**Updated:** 16 December 2026

## Executive status

ASTRION has a public brand website, a documented bilingual product hypothesis, an interactive static prototype, GitHub operating plans, a HubSpot company record, initial international market research, a US discovery-candidate list and a preliminary payment-provider assessment.

**ASTRION is not yet a launched SaaS business.** There are no validated paying customers, recorded customer interviews, approved merchant account or tested payout, production backend, real AI integration, or security approval for customer data.

The next milestone is a **supervised, secure pilot**, not a broad public launch.

## Strategy held constant

- International AI company and research ambition from day one.
- First commercial product hypothesis: ASTRION Business Assistant.
- Product languages: English and French.
- Initial customer discovery focus: United States.
- Candidate segments: home/property services and small B2B service providers.
- No Tunisian customer targeting. Founder-side legal, tax, banking and payout feasibility is separate.
- Do not select a niche until customer evidence supports it.
- Human approval for every external message and quotation.
- No paid infrastructure, AI API, incorporation or marketing spend without a defined budget and founder approval.
- Static prototype uses synthetic data only.

## Verified delivery

| Area | Evidence | Status |
|---|---|---|
| Brand and public presence | ASTRION name, bilingual public website and mission | Available; commercial/legal review remains |
| Product definition | MVP workflow for enquiry qualification, replies, quotes and follow-ups | Hypothesis documented |
| Interactive prototype | prototype/index.html; fictional records; simulated drafting; no external sending | Demo only |
| Quote arithmetic | 10 deterministic tests; latest CI run passed 10/10 | Helper tests passed |
| Bilingual source checks | 54 English/French keys match; all markup references resolve; no duplicate IDs | Source check passed |
| Product QA | QA report records completed checks and outstanding tests | Partial |
| Market intelligence | Initial country review and two US segment hypotheses | Desk research only |
| Discovery recruitment | 30 US business candidates across four metro areas | Candidates, not validated prospects |
| Discovery materials | Interview kit, outreach preparation and five-minute demo script | Prepared; no outreach sent |
| CRM | ASTRION company record exists in HubSpot | Complete; sample contact/deal are demo data |
| Payment feasibility | Paddle first-pass policy review; Stripe constraints documented | Unconfirmed |
| Engineering design | Secure backend architecture proposed | Not implemented |
| Specialist team | Eleven specialist workstream roles documented | Human-led, not autonomous agents |

## Release stages and acceptance gates

### Gate 1 — Customer problem validation

Conduct 10–15 interviews across both candidate segments. With consent, observe at least three redacted workflows. Record enquiry volume, channels, missing information, quote complexity, follow-up failures, current tools, time cost, buyer authority and willingness to pay. Compare both segments using the evidence-weighted scorecard.

**Exit:** one segment has materially stronger evidence of frequent, costly, repeatable pain and credible willingness to pay. If neither does, revise the product hypothesis.

**Owner:** Founder, supported by ATLAS, PULSE and QUANT.  
**Blocker:** buyer access and founder-authorised outreach.

### Gate 2 — Merchant and operating feasibility

Obtain written Paddle guidance for the actual seller profile, founder residence, legal setup, identity documents and payout destination. Confirm accepted payout rails, receiving-bank acceptance, currency, FX, fees, thresholds, reserves and timing. Compare at least one alternative merchant-of-record provider. Obtain qualified legal/tax review before incorporation or taking payments.

**Exit:** a documented compliant seller route exists and a test payout can be completed without misrepresentation.

**Owner:** LEDGER and PAYFLOW, with founder and professional review.  
**Blocker:** provider response and accurate seller facts.  
**Never:** use false addresses, borrowed accounts or a foreign company solely as a payment workaround.

### Gate 3 — Product usability and prototype quality

Test desktop Chrome/Edge/Firefox and Android Chrome. Verify English/French parity, all statuses, empty states, prompts and errors. Test keyboard navigation, focus, screen-reader labels and contrast. Test enquiry creation, selection, search, filtering, staged status, save and follow-up date. Test quote boundaries and clearly label calculations as indicative, not tax advice. Verify no customer data is retained or transmitted.

**Exit:** documented manual QA with no blocker affecting the demo, privacy disclosure or safe use.

**Owner:** NOVA, FORGE and SENTINEL.  
**Status:** source checks and quote-helper CI passed; independent browser/device QA outstanding.

### Gate 4 — Secure pilot engineering

Choose hosting, database, authentication and AI provider only after budget and data-residency constraints are set. Separate development, staging and production. Implement authentication and server-side tenant authorization. Test cross-tenant denial on every data endpoint. Add tenant-scoped storage, audit events, backups and tested restore, export and deletion. Keep provider keys server-side. Add input/output validation, prompt-injection controls, rate limits, usage caps and a kill switch. Preserve a manual fallback. No autonomous external messages.

**Exit:** security review has no unresolved critical/high findings; tenant isolation, backup/restore, deletion/export and AI safety tests pass.

**Owner:** FORGE and SENTINEL.  
**Status:** architecture proposed; implementation not started.

### Gate 5 — Supervised pilot

Define written scope, duration, price or research terms, data terms and support expectations. Obtain consent and minimise data. Keep human approval for generated content and quotes. Measure processing time, missing-information capture, draft usefulness, quote preparation, follow-up completion, AI error rate, support time and cost per account.

**Exit:** repeated usage, buyer value and viable unit economics justify a paid-launch decision.

**Owner:** NOVA, PULSE, LEDGER and SENTINEL.  
**Status:** blocked by Gates 1–4.

### Gate 6 — Public commercial launch

Require verified merchant account and successful payout test; approved pricing and refund/cancellation process; accurate product, terms, privacy, refund and support pages; monitoring, support, incident response and backups; security/privacy review; tested onboarding, billing and account deletion; and claims that match demonstrated capability.

**Exit:** all prior gates pass and founder explicitly approves launch.

## Founder decisions before paid engineering

1. **Maximum monthly operating budget:** recommended planning baseline is $0 recurring spend until interviews and payout feasibility are confirmed. Any paid service requires separate approval.
2. **Data residency:** whether US-only hosting is acceptable for an initial US pilot, subject to customer and legal requirements.
3. **AI integration:** remain deterministic/manual for discovery; later compare server-side providers on privacy, quality and capped cost.
4. **Customer access:** approve a bounded, individually reviewed outreach experiment before any contact is sent. No bulk outreach.

**Default recommendation:** do not build a production backend yet. First secure customer evidence and seller/payout feasibility while completing low-cost prototype QA.

## Current risk register

| Risk | Severity | Mitigation |
|---|---|---|
| No customer validation | Critical | Founder-led interviews before niche selection or production build |
| No confirmed payout route | Critical | Written provider confirmation and test payout before paid launch |
| No backend/auth/tenant isolation | Critical | No real customer data; implement and test before pilot |
| No production AI integration | High | Disclose simulated demo; evaluate server-side provider later |
| Currency and tax limitations | High | Keep calculator indicative; use currency-aware minor units and jurisdiction review before production |
| Prototype not browser/device tested | High | Complete desktop/Android and accessibility QA |
| Candidate list quality | Medium | Verify business fit and contact route before outreach |
| Operating constraints unresolved | High | Set budget, legal and data-residency boundaries before procurement |

## Immediate execution queue

1. Obtain written Paddle eligibility and payout guidance; request is drafted but not sent.
2. Complete desktop and Android browser QA of the static demo.
3. Verify US discovery candidates and narrow to a balanced shortlist; do not contact or import without approval.
4. Conduct interviews after outreach is approved.
5. Select the first segment from evidence.
6. Implement the minimum secure pilot backend only after Gates 1 and 2 produce evidence.

## Definition of complete

The first commercial milestone is complete when a validated segment and workflow are documented; a secure bilingual MVP works for consenting pilot users; merchant onboarding and payout are verified; pilot value and unit economics are measured; privacy, security, support and operational processes pass review; public claims match demonstrated capability; and the founder approves launch.

A public website, demo, CRM record or passing unit-test suite alone does not satisfy this definition.
