# ASTRION — Sprint 2 Execution Record

**Date:** 16 December 2026  
**Sprint objective:** Validate the enquiry-to-quote problem, establish HubSpot-first integration requirements, and prepare the supervised prototype for testing.  
**Status:** In progress; no customer interviews or pilots are claimed as completed.

## 1. Founder decisions carried forward

- The first customer segment must be selected by market research, not assumed.
- English and French are the first product languages.
- The product hypothesis is a supervised assistant for small service businesses: understand enquiries, identify missing information, prepare reply/quotation drafts, and organize follow-up.
- HubSpot is the first CRM connector; the internal CRM adapter must remain provider-independent.

## 2. Current project assets inspected

- `product/MVP_SPEC.md`: v0.1 workflow, screens, requirements, acceptance criteria and non-goals.
- `product/VALIDATION_PLAN.md`: compare home/property services with small B2B service providers; no primary interviews completed.
- `product/INTERVIEW_KIT.md`: bilingual interview scripts, consent rules, record template and evidence scorecard.
- `product/BACKEND_ARCHITECTURE.md`: proposed tenant-safe backend; not implemented.
- `product/PROTOTYPE_QA.md`: test plan; browser/device execution remains outstanding.
- `prototype/index.html`: responsive bilingual simulated prototype; no backend or real AI connected.
- `product/quote-calculator.mjs`: deterministic quote arithmetic helper and test target.

## 3. HubSpot connector decision

HubSpot is first, with an adapter boundary for future CRM providers. The full design is in [HUBSPOT_INTEGRATION_PLAN.md](HUBSPOT_INTEGRATION_PLAN.md).

Read-only discovery of the connected Astrion AGI portal confirmed standard properties relevant to the mapping: contact preferred language, job title and industry; company name, website, domain, country, industry and employee count; deal name, pipeline, stage, amount and description.

The portal is not fully onboarded. The previously inspected CRM had two contacts and one deal, including sample records. They are not verified prospects. No CRM objects, custom properties, pipeline stages, workflows or associations were changed.

The ChatGPT HubSpot connector is not the same as an ASTRION product OAuth app. Product integration requires a dedicated HubSpot developer app and a separate test portal.

## 4. Publicly discoverable seed research

The following is a seed list for manual qualification, not a verified list of willing buyers. Directory descriptions and size bands are not independently audited. Do not send outreach until each business website, fit, contact route and applicable marketing rules are checked.

### Segment candidate B — UK digital / web agencies

Source: AgencyIndex UK directory, pages 1 and 2, accessed 16 December 2026:
https://www.marketingagencyindex.com/uk/agency

| Company | Directory location | Directory size band | Initial fit note |
|---|---|---:|---|
| STRINGERSEO Limited | Brighton | 2–10 | SEO/content agency |
| Mobiteam UK | London | 11–50 | Web/design/development |
| Mass Reach | London | 2–10 | B2B and ecommerce lead generation |
| pjm:digital | Leeds | 2–10 | Ecommerce and digital agency |
| The Marketing Optimist | Leeds | 2–10 | Marketing for businesses |
| Altlier | London | 2–10 | Web, branding and marketing |
| Supplyant | Northampton | 11–50 | Ecommerce marketing and web |
| DESIGN DPI | Leeds | 2–10 | Creative, web and software |
| Coda | Bournemouth | 11–50 | B2B marketing consultancy |
| Herron | Sheffield | 11–50 | Creative and digital agency |
| Newton Day | London | 11–50 | Marketing and automation |
| Blazon Agency | London | 2–10 | Campaign and marketing agency |
| We Are Jungle | Portsmouth | 2–10 | Digital and ecommerce agency |
| Rouge Media | Reading | 11–50 | Digital design and web agency |
| Launch Digital | Glasgow | 2–10 | Marketing agency |
| Volume Marketing | Manchester | 2–10 | Digital marketing |
| Synmek | London | 2–10 | Web design/development |
| Rise Marketing | London | 2–10 | Growth marketing collective |
| Scoot | Glasgow | 2–10 | Digital agency |
| Invanity | Oxford | 11–50 | Revenue-focused marketing agency |
| REASON8 Marketing | Leicester | 2–10 | Web, SEO and marketing |
| Reason8 | Leicester | 2–10 | Website and SEO services |
| Appeal Digital | Bristol | 11–50 | Web and digital development |
| RJM Digital | London / Eastbourne | 2–10 | SEO, web and Google Ads |

Directory entries describe the companies and size bands; inclusion does not imply that they use HubSpot, have the target pain, or have agreed to an interview.

### Segment candidate A — French home/property service companies

Source: Conclusia market overview, accessed 16 December 2026:
https://markets.conclusia.io/en/small-repairs-cleaning-and-diy-home-services/

| Company | Reported country | Reported employee band |
|---|---|---:|
| BAELDEN SAS | France | 51–200 |
| OK Service | France | 51–200 |
| C.A.T. Control Systems B.V. | Netherlands | 11–50 |
| H & Proximité | France | 11–50 |
| Multihelpers | Spain | 11–50 |
| NAJA | France | 11–50 |
| Seguin & Müller Service GmbH | Germany | 11–50 |
| TravauxChezVous | France | 11–50 |
| VD16MULTISERVICES | France | 11–50 |

These are category examples, not perfect ICP matches: several exceed the initial 1–10 employee hypothesis. Use them to understand the market and discover smaller local operators; do not count them as qualified prospects without verification.

## 5. Research access blocker

Apollo's connected workspace is on a Free plan that denies access to its AI prospecting endpoint. The attempted search returned an authorization error; no Apollo prospect list was created, no credits were spent, and no Apollo records were changed.

Therefore:
- The directory seed list above is the current public-source research output.
- No verified decision-maker names, emails or phone numbers are claimed.
- Do not bulk-enrich or import these businesses into HubSpot.
- The next responsible step is manual website verification and permission-aware recruitment for discovery interviews.

## 6. Interview execution target

Target 10–15 owner/manager interviews across both segments, aiming for at least five per segment where possible. Use the existing bilingual [INTERVIEW_KIT.md](INTERVIEW_KIT.md).

Record only anonymised business-level notes with consent. Do not collect private customer records, passwords, unredacted messages or confidential quotes. No interviews are yet recorded as complete.

Decision threshold:
- At least 5 of 10 interviewees describe a frequent, costly workflow problem.
- At least 3 agree to a defined supervised prototype test.
- Compare frequency, time cost, existing workaround, buyer access and pilot commitment by segment.
- Choose the beachhead only after comparing evidence; if neither qualifies, revise the problem.

## 7. Prototype and QA status

The existing prototype is a bilingual simulated workflow with synthetic sample enquiries, editable draft replies, status management and a deterministic quote builder. It is not connected to real AI, a backend, persistent storage or HubSpot.

Before any real pilot:
- Execute the checklist in `product/PROTOTYPE_QA.md` on mobile and desktop.
- Verify quote arithmetic and invalid-input handling.
- Keep real customer data out of the static demo.
- Build authentication, tenant isolation, server-side AI, audit logs and deletion/export controls before accepting personal data.
- Keep human approval mandatory for every external communication and quotation.

## 8. Sprint deliverables completed in this change

- Added `product/HUBSPOT_INTEGRATION_PLAN.md`.
- Added this sprint execution record.
- Added a README link to the HubSpot integration plan.
- Opened draft PR #10 for review; it is not merged.

## 9. Next actions

1. Review and merge the HubSpot integration plan PR after repository checks.
2. Verify the seed businesses from their official websites and find appropriate public business contact routes.
3. Recruit discovery interviews in English and French, recording evidence rather than enthusiasm.
4. Execute prototype QA and log defects; do not claim a pass before running each test.
5. Decide the first segment from interview evidence.
6. Create a dedicated HubSpot developer test app and test portal before implementing OAuth.
