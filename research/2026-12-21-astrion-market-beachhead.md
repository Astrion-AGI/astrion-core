# ASTRION Market Beachhead Assessment
**Evidence cut-off:** 21 December 2026  
**Decision being supported:** choose one narrow first-customer segment and a low-cost problem to validate before building more product.

## Executive decision

**Best hypothesis to test first:** independent commercial HVAC, refrigeration and building-maintenance contractors that receive service requests or RFQs through email, phone and web forms, and still assemble quote-ready information manually.

Do **not** launch as another general field-service management platform or generic AI receptionist. Established vendors already sell scheduling, quoting, follow-up, voice AI and AI assistants. ASTRION should test a narrow, integration-light layer that turns messy inbound requests into complete, reviewable quote work packets and drafts the missing-information questions.

This is a **testable hypothesis, not a validated niche**. Public research demonstrates operational friction and AI adoption, but it does not prove that these firms will buy ASTRION. Five buyer interviews and at least one paid pilot remain the validation gate.

## Evidence

### 1. Small businesses are adopting AI, but integration remains incomplete

- The Federal Reserve Banks' 2026 Report on Employer Firms says 46% of firms reported current AI use; among AI users, 44% had partially integrated AI into business processes and only 7% had fully integrated it. Accuracy and adapting tools to business needs were common challenges (46% and 43%, respectively). The survey covered 6,525 small employer firms (1–499 employees) and was a nationwide convenience sample. [Federal Reserve Banks, 2026 Report on Employer Firms](https://www.fedsmallbusiness.org/reports/survey/2026-report-on-employer-firms)
- The U.S. Chamber's 2025 report says 58% of small businesses used generative AI, up from 40% in 2024 and 23% in 2023. [U.S. Chamber, 2025 Empowering Small Business](https://www.uschamber.com/technology/empowering-small-business-the-impact-of-technology-on-u-s-small-business)
- Eurostat reports 20.0% of EU enterprises with 10+ employees used AI in 2025, up 6.5 percentage points from 2024. This is useful evidence for European market readiness, but it does not isolate the microbusiness segment. [Eurostat, 11 December 2025](https://ec.europa.eu/eurostat/web/products-eurostat-news/w/ddn-20251211-2)

**Interpretation:** AI interest is real, but many businesses still need implementation help that fits their actual workflow. ASTRION should sell a measurable operational result, not “AI”.

### 2. Field-service and commercial-contractor workflows show measurable friction

- Jobber surveyed more than 1,000 U.S. home-service business owners across HVAC, plumbing, roofing, cleaning, lawn care and other trades for its 2026 report. It reports customer communication as one of the most time-consuming daily tasks for 40% of respondents and quoting for 37%. Only 20% said they respond to leads within an hour; 60% respond the same day. Among AI users, 54% use AI for estimates/quotes/contracts, 52% for invoices and 51% for business writing. [Jobber, 2026 Home Service Trends Report](https://www.getjobber.com/home-service-trends-report/)
- Salesforce's 2025 State of Service research reports field-service mobile workers estimate 18% of their working hours—over seven hours in a standard week—are spent on low-value admin tasks. 37% of technicians say admin tasks keep them from their actual jobs. This is a vendor-sponsored survey and should be treated as directional, not a universal productivity benchmark. [Salesforce, State of Service 2025](https://www.salesforce.com/en-ca/wp-content/uploads/sites/8/documents/PDF/salesforce-state-of-service-7th-edition-2025-ca.pdf)
- ServiceTrade's 2026 survey of 927 contractors reports 57% of teams spend at least a quarter of their week on repetitive tasks, 70% still coordinate by email, 72% sometimes or often start jobs without the required history, and 64% say repair opportunities sometimes or often go unquoted because staff lack time to follow them up. This is a specialist software vendor's survey; the sample's representativeness and exact segment mix should be checked before extrapolating. [ServiceTrade, AI in Field Service: 2026 Survey](https://servicetrade.com/resources/reports/ai-on-the-job-full/)

**Interpretation:** quote preparation, customer communication, email coordination and missing information are recurring workflow problems. Commercial contractors look especially promising because their work can be less standardized and more information-heavy than simple residential jobs. This is a hypothesis to validate with owners and office managers.

### 3. Competitive pressure is already substantial

| Competitor | Current public positioning/pricing evidence | Implication for ASTRION |
|---|---|---|
| Jobber | Core from $29/month and Connect from $99/month with annual billing; includes quoting, customer management, automated quote/invoice follow-up, workflow automations and AI features. [Official pricing](https://www.getjobber.com/pricing/) | Do not compete feature-for-feature with residential service management. |
| Housecall Pro | Basic plan shown at $59/month billed annually; product includes scheduling, estimates, invoicing, and AI team-member features. [Official pricing](https://www.housecallpro.com/pricing/) | A generic AI receptionist or quote generator is not differentiated. |
| ServiceTitan | Custom pricing; broad operating platform with scheduling, dispatch, call booking, invoicing, estimates and AI automation packages. [Official pricing](https://www.servicetitan.com/pricing) | Avoid replacing a full operating system; integration and enterprise sales would be expensive. |

Prices are snapshots from official pages accessed on the evidence cut-off date and can change by billing term, seat count, promotion, region and tax.

**Competitive conclusion:** the market is not empty. The possible opening is an assistant that works across existing email/forms and a customer's current tools, handles messy inbound RFQs, supports English/French, and leaves price decisions and external sending to a human. Whether this is sufficiently differentiated is not yet proven.

## Segment comparison

| Candidate segment | Pain evidence | Competitive intensity | First-product fit | Current verdict |
|---|---|---|---|---|
| Residential home-service firms (HVAC/plumbing/electrical) | Strong: lead response, quoting, communication and admin are measured | Very high: Jobber, Housecall Pro and other suites already include AI and automation | Medium; would need integrations or a narrow underserved workflow | Do not target broadly |
| Commercial HVAC/refrigeration/building-maintenance contractors | Strong directional evidence for repetitive admin, email coordination, missing job history and unquoted work | High but more fragmented; larger suites exist, and the exact small-firm gap needs research | High for a quote-intake and information-completion assistant | **First hypothesis to validate** |
| Custom fabrication/job shops | Potentially high RFQ/quote pain, but evidence reviewed so far is weaker and quoting requires domain-specific cost/engineering judgment | Specialist quoting/ERP tools exist; needs deeper competitor research | Medium-low for a first release; pricing accuracy and drawing interpretation add risk | Keep as challenger segment |
| General B2B agencies | AI adoption and writing use are high | Extremely high; generic AI writing and CRM automation are commoditized | Low differentiation | Do not start here |

## Recommended first product wedge

Working name: **ASTRION Intake Desk** (internal concept only).

1. Capture an inbound service request/RFQ from a form or forwarded email.
2. Extract customer, site, asset/equipment, requested work, urgency, preferred visit window and supplied attachments.
3. Identify missing details and draft a concise clarification message in English or French.
4. Create a structured work packet for a human estimator/dispatcher.
5. Draft a quote from the customer's approved pricebook/template; never invent prices, labor, parts or availability.
6. Track whether the quote was reviewed, sent by the customer, won or lost, and prompt the internal owner about stale quotes.

**MVP exclusions:** no autonomous pricing, no sending messages without human approval, no scheduling promises, no payment collection, no replacing the customer's FSM/CRM, and no sensitive technical or customer data beyond what is needed.

The first prototype already has an enquiry pipeline and quote builder. The next work should validate the workflow and adapt the prototype to a real segment—not add more generic dashboard features.

## Five-interview validation plan

Interview owners, general managers or office/estimating coordinators at independent commercial HVAC, refrigeration and building-maintenance firms in the U.S., Canada, U.K., Australia and Western Europe. Do not send outreach until the founder approves the exact message and prospect list.

Ask:
1. Walk me through the last new service request or RFQ, from arrival to a quote or scheduled visit.
2. Where did the request arrive, and who handled it?
3. What information was usually missing, and how was it collected?
4. How many requests or quotes do you process in a normal week?
5. How long does intake and quote preparation take, and what gets delayed when the team is busy?
6. What happens to requests received after hours or while technicians are on jobs?
7. Which systems do you already use for email, quoting, dispatch and customer records?
8. What have you tried to improve this, and what did it cost?
9. If an assistant produced a complete, human-reviewable work packet and draft clarification/quote, what would make it valuable—or unusable?
10. What result would justify paying for it, and who would approve the purchase?

Record concrete examples, frequency, current workaround, cost/time impact, buyer authority and willingness to pay. Do not count compliments or “interesting idea” as demand.

### Go/no-go criteria

Continue only if the interviews show:
- At least 3 of 5 describe the same frequent intake/quote bottleneck without being prompted.
- At least 2 can quantify meaningful time lost, delayed quotes or unquoted opportunities.
- At least 2 agree to test a prototype using synthetic or properly permissioned data.
- At least 1 buyer is willing to pay for a narrowly scoped pilot after seeing the workflow.

If those thresholds fail, compare the job-shop/RFQ segment before building further.

## What is still unknown

- No independent market-size estimate for the exact proposed micro-segment has been established; no TAM/SAM/SOM figure is claimed.
- The share of small commercial contractors already using Jobber, ServiceTrade, BuildOps, ServiceTitan or other systems is not established.
- The precise willingness to pay for an integration-light RFQ assistant is unknown.
- English/French demand by geography and trade is not yet quantified.
- The cited vendor surveys may overrepresent their own customer base or technology adopters.

## Immediate next steps

1. Build a prospect universe of 30–50 firms matching the narrow ICP, using public company information and company-level filters only.
2. Prepare an interview-only outreach draft for founder review; do not send it.
3. Create a synthetic end-to-end demonstration using a realistic commercial HVAC service request.
4. Run the five interviews and update this assessment from evidence.
5. Only then choose the first commercial segment and a price test.

**Current decision:** validate commercial HVAC/refrigeration service contractors first; do not claim product-market fit, do not scale build-out, and do not spend money before a paying pilot.


## Preliminary company sample (research only; not contacted)

Apollo's free shallow company lookup was used to discover candidates; its employee/location/industry filters are approximate and its returned records are not proof of fit. Each row below was then checked against public company information. This is a **candidate sample**, not a validated prospect list. No contact details were enriched and no outreach was sent.

| Candidate | Market | Publicly verified evidence | Qualification notes |
|---|---|---|---|
| [AC Mechanical Refrigeration Ltd](https://acmech.ca/) | Ottawa, Canada | Commercial/industrial HVAC-R, industrial refrigeration, maintenance and emergency service; LinkedIn lists 11–50 employees. | Strong initial interview candidate: specialist service and maintenance, appears within the target size band. |
| [Sterling Industrial Refrigeration](https://sterling-refrigeration.com/) | North Carolina, U.S. | Company says it has 30+ employees, 500+ projects, and provides design/build, preventive maintenance and 24/7 support. | Strong candidate: specialist refrigeration with repeat customers and maintenance workflow. |
| [Seward Refrigeration Ltd](https://sewardrl.co.uk/) | Manchester / U.K. | Industrial and heavy-commercial refrigeration design, installation, service and maintenance; LinkedIn shows 50 employees. | Strong candidate: independent specialist with nationwide service and recurring maintenance. |
| [Industrial Refrigeration Service, Inc.](https://www.industrialrefrigserv.com/) | U.S. | Industrial refrigeration, process piping and HVAC; design, engineering, fabrication, installation, service and maintenance. | Good workflow fit; employee count not independently confirmed. |
| [Bel Air Mechanical, Inc.](https://www.belairmechanical.com/) | San Francisco Bay Area, U.S. | Commercial HVAC service, maintenance contracts, design/build and tenant improvements. | Potential candidate; company size and current workflow require verification. |
| [Thor Plumbing & Heating Ltd.](https://thorplumbing.ca/) | Winnipeg, Canada | Commercial mechanical contracting, building maintenance and emergency service; company website references seven current contract customers. | Potential candidate; employee count and request/quote volume require verification. |

### Useful exclusions from the initial sample
- CustomAir publicly reports 110+ technicians and 50+ office support staff: likely too large for the first small-business beachhead.
- Donnelly Mechanical reports 200+ employees: outside the initial small-firm hypothesis.
- Alliance Industrial Refrigeration reports a team of more than 75 full-time technical staff: likely a later-stage account, not a first pilot.
- HVAC Systems & Solutions is described as a wholesale supplier/distributor rather than a direct service contractor: not the target workflow.

Sources for this sample: [AC Mechanical company profile](https://acmech.ca/), [AC Mechanical LinkedIn company page](https://ca.linkedin.com/company/ac-mechanical-ltd), [Sterling company profile](https://sterling-refrigeration.com/about/), [Seward company profile](https://sewardrl.co.uk/), [Seward LinkedIn company page](https://uk.linkedin.com/company/seward-refrigeration-ltd), [Industrial Refrigeration Service](https://www.industrialrefrigserv.com/), [Bel Air Mechanical](https://www.belairmechanical.com/about-us/), [Thor Plumbing & Heating](https://thorplumbing.ca/), [CustomAir](https://customair.ca/), [Donnelly Mechanical](https://donnellymech.com/), [Alliance Industrial Refrigeration](https://www.therefrigerationalliance.com/services), [HVAC Systems & Solutions](https://www.hvacsystems.ca/).

**Next research task:** verify actual request volume, current systems, estimator/office staffing and owner willingness to pay for the six candidates before choosing any one as an interview target. Public websites cannot establish those facts.

## Demonstration asset
A bilingual, synthetic commercial refrigeration intake case is available at [`research/synthetic-intake-demo-case.md`](./synthetic-intake-demo-case.md). It demonstrates structured intake, missing-information detection, English/French clarification drafts and a quote template that deliberately leaves price and availability blank for human review. All details are fictional.
