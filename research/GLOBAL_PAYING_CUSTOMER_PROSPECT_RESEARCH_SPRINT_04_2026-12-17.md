# Global Paying-Customer Prospect Research — Sprint 04
Date: 2026-12-17
Status: desk research; hypotheses only; no outreach or customer validation.

## Decision question
Which narrow business segment gives ASTRION the best realistic chance of securing a first paid customer and reaching $500–$1,000/month, given founder-side payment constraints, a <$20/month initial infrastructure ceiling, and limited delivery capacity?

## Current leading hypotheses (not a final selection)

### 1. MSPs / IT service providers (provisional lead)
Target profile to test:
- Independent MSP / IT support provider, approximately 10–100 staff, US/UK/Canada/Australia.
- Runs a PSA/ticketing stack (e.g. ConnectWise, HaloPSA, Autotask) and documentation/knowledge base tools.
- Has visible AI spend or public Copilot/Claude/automation adoption.
- Operational pain: high-volume repetitive ticket intake, classification, QA, technician handoffs, client reporting, follow-up and knowledge capture.
- Buyer: owner, COO, service delivery director, operations lead.
- ASTRION wedge: fixed-scope workflow audit + one human-approved automation that improves a measurable operational metric. Do not compete as a generic PSA or autonomous ticket agent.

Evidence:
- Intuit's 2026 administrative sample recorded standalone paid-AI subscriptions in 12% of US, 11% of Canadian and 7% of UK businesses in its platform sample. This is not a national census and does not prove willingness to buy ASTRION.
- Mynt Q3 2026 card transaction analysis reports software/IT firms have the highest share of AI-buying companies paying for coding tools (37%); marketing/advertising, finance and staffing also show meaningful paid-tool activity. This measures specific vendor categories among AI-buying firms, not all firms.
- LeafTech public case study reports Copilot use to improve ticket triage, documentation and client follow-up; vendor case study, results not independently audited.
- Starport Managed Services case study describes AI agents embedded in ticket triage and administrative pre-work.
- A published 45-person MSP implementation case study reports a custom Claude agent integrated with HaloPSA and IT Glue, with a $1,500 audit, $16,000 build and $2,500/month plan. This is an agency's own case study and price claim, not a market average.
- Competitive risk: mature PSA/RMM vendors and AI implementation partners already offer ticket agents, reporting and integrations. ASTRION needs a narrower underserved workflow and proof of ROI.

### 2. Recruitment / staffing agencies
Target profile:
- Independent specialist recruitment agency, roughly 5–50 recruiters, UK/US/Canada/Australia.
- Existing ATS/CRM (Bullhorn, Recruiterflow, Vincere, etc.), paid AI or automation evidence.
- Pain: candidate record hygiene, interview scheduling, interview-note capture, candidate/client status updates, commission/reporting administration.
- Buyer: agency founder, managing director, operations director.
- ASTRION wedge: workflow integration across existing ATS, calendar and email; human-approved candidate/client communication.
- Risk: AI is already heavily used for recruitment admin; incumbent ATS platforms and specialist vendors may have closed the gap. Candidate data/privacy and employment decision risks mean avoid automated screening/ranking decisions.

Evidence:
- ATLAS 2026 recruitment benchmark reports 80.82% of surveyed respondents use AI for admin/data entry, 61.64% for candidate outreach/messaging, and 49.32% for sourcing. Survey base and representativeness need checking before using as population estimates.
- Joynes & Hunt case study describes Recruiterflow adoption and 200+ automations; this is evidence of technology maturity, but likely a poor first prospect for a basic automation offer.
- Mynt reports staffing/business-support AI-buying firms have paid use of coding and content/design tools, but this does not establish recruitment-software spend or ASTRION WTP.

### 3. Construction / industrial B2B receivables operations
Target profile:
- Construction subcontractor, engineering supplier, industrial distributor or specialist trade contractor, approximately 20–200 employees.
- Meaningful recurring invoice volume, finance/admin team, existing accounting/ERP stack, evidence of collection software or paid AI.
- Pain: disputed/missing invoice documentation, PO/approval matching, customer-specific follow-up sequences, promise-to-pay tracking, escalation preparation and cash forecasting.
- Buyer: finance director, controller, owner, AR manager.
- ASTRION wedge: exception queue and evidence gathering layered over existing accounting/ERP; no autonomous legal threats, payment handling or collection promises.
- Risk: late payment is sometimes caused by debtor insolvency/liquidity, not poor workflow. Dedicated AR vendors are established and ASTRION must not claim it can make debtors pay.

Evidence:
- Billtrust survey of 350 US CFOs/finance leaders reports 82% say typical B2B customers pay after due dates; 82% say earned-but-uncollected revenue caused them to delay/scale back plans. Vendor-sponsored survey; not a population census.
- Chaser's 2026 report indicates construction/engineering respondents experienced particularly severe late payment; sample limitations must be examined.
- Lhoest Frères (Belgium, industrial construction) case study reports use of Recovr for AR follow-up. Vendor case study; it signals a budgeted solution category, not a prospect likely to switch.
- A 2026 Aston AI case study describes a French plumbing/tiling/heating SME with recurring invoices and ad hoc collections that bought a dedicated collection solution. Vendor case study.
- Construction has relatively low paid-AI adoption compared with IT, so the segment may be better for conventional workflow automation than AI-specific selling.

## Evidence hierarchy and interpretation
1. Transaction-based paid-spend data is stronger evidence of category spending than self-reported AI use, but it is still not proof of ASTRION-specific WTP.
2. Public vendor/customer case studies establish that a workflow has been purchased somewhere; vendor-selected outcomes and prices are not market averages.
3. Job ads, technology stack mentions and AI-related posts are qualification signals only. They must not be coded as verified paid spend without evidence of an actual subscription, contract or procurement.
4. Customer interviews, paid pilots and conversion data are absent. No market has been validated.

## Cross-sector quantitative evidence
- Intuit 2026: paid standalone AI subscriptions at least once during 2021–2025 among its SMB platform sample: US 12%, Canada 11%, UK 7%; 5.335m firms in the administrative sample. Selection: QuickBooks platform businesses with at least 12 months of complete monthly revenue. Not a national census.
- UK Government 2026 AI Adoption Survey: 32% of businesses used AI; 47% of businesses able to estimate AI spend reported zero AI expenditure in 2025. Adoption is not paid spend.
- Mynt Q3 2026 transaction report: among AI-buying companies, software/IT had 37% paying for coding tools; staffing/business support 26%; finance/insurance 31%; construction 18%. These are tool-category shares within AI-buying companies, not sector-wide AI payment rates.
- US Federal Reserve 2026 employer firm survey: AI users reported accuracy and adapting tools to business needs as common challenges; this supports investigating implementation friction, not assuming willingness to pay.
- UK 2026 recruitment benchmark: 80.82% admin/data-entry AI use among survey respondents. Do not generalize without sample audit.

## Preliminary comparison (qualitative, not econometric)
| Dimension | MSP workflow | Recruitment admin | Construction AR |
|---|---|---|---|
| Paid AI/automation signal | High relative to broad SMB baseline | Moderate-high | Low AI signal; established AR software spend |
| Pain frequency | Daily / per ticket | Daily / per candidate | Weekly / per invoice exception |
| Economic value measurability | Strong: technician minutes, SLA, ticket backlog | Strong: recruiter hours, candidate response time | Strong: DSO, overdue balances, admin time |
| Incumbent competition | High | Very high | High |
| Regulatory / data risk | Moderate; client IT/security data | High; candidate personal data and employment decisions | Moderate; financial and customer data |
| 7–14 day service feasibility | Moderate-high if read-only/human-approved integration | Moderate; ATS integrations and data protection add complexity | Moderate; accounting/ERP variability |
| Provisional status | Lead hypothesis | Secondary hypothesis | High-pain alternative |

No numerical composite score is assigned yet because prospect-level evidence, comparable offer response and payment feasibility are incomplete. Do not call this an econometric result.

## Next research work
1. Build a prospect evidence register of 30–40 firms across the three hypotheses, with public source URL, country, employee band, buyer, software stack, paid-AI evidence grade (0–4), pain evidence, and confidence.
2. Separate firms with verified paid AI spend from those with only AI use or no public evidence. Include a matched high-pain/no-known-AI-spend comparison cohort.
3. Exclude large enterprises and firms whose workflow is already demonstrably solved by an incumbent unless a clear unresolved exception is documented.
4. Estimate bottom-up reachable market from named firms and realistic service capacity, not broad AI market size.
5. Calculate offer-level unit economics: delivery hours, software/API costs, acquisition effort, gross margin, support burden and likely recurring revenue.
6. Reassess founder-side payment feasibility for service invoices separately from software merchant-of-record options. No payment method is approved yet.
7. Prepare a five-interview sampling plan; do not contact anyone until founder explicitly approves.
8. Run a same-offer, same-price cohort comparison only after founder approval. Record response, meeting, confirmed pain, proposal, paid pilot, time-to-payment and delivery margin. Use Bayesian updating only as actual outcomes accumulate.

## Guardrails
- No outreach, email, calls, CRM imports, payments, credentials or legal commitments.
- No claim that prospects have agreed to buy.
- No assumption that a public AI use signal means paid spend.
- No autonomous external messaging or financial actions.
- The founder's first commercial objective remains a first paying customer, then a repeatable path to $500–$1,000/month.
