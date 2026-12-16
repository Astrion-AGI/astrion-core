# ASTRION Prospect Evidence Register — MSP and Adjacent Workflows
Date: 2026-12-17
Research sprint: 05
Status: public-source desk research only. No outreach, interviews, CRM import, or customer validation.

## Executive finding

The research confirms a real market for paid AI-enabled MSP workflow automation, but it also reveals a strategic trap: many visible MSP case studies already deploy ConnectWise AI Agents, Thread, Copilot, or custom agents for ticket triage. ASTRION should not enter with a generic ticket-triage product.

The strongest initial wedge to test is a **human-approved MSP operations exception layer** around workflows that are not clearly solved by the existing PSA/RMM stack:
1. client onboarding/offboarding evidence and task coordination across PSA, Microsoft 365, identity, endpoint, documentation, and billing systems;
2. quote-request intake, completeness checks, approval routing, and proposal preparation;
3. service-quality / documentation QA and recurring-issue insight reports;
4. billing exceptions and agreement/asset reconciliation;
5. client-facing QBR/service report preparation.

These are hypotheses from public descriptions and vendor case studies. They require buyer interviews and pilot evidence before selection.

## Evidence rules

- Grade A (verified spend): public contract, invoice, procurement record, or explicit paid amount confirmed by a reliable source.
- Grade B (commercial deployment evidence): named company is publicly documented using a commercial AI product/agent or custom AI implementation; actual price/payment not independently confirmed.
- Grade C (AI use / maturity): public AI adoption or AI service activity, but no clear paid deployment evidence.
- Grade D (pain only): public operational pain, no public AI-spend evidence.
- A public vendor case study is not independent proof of outcomes. Vendor-reported metrics are marked as such.
- None of these companies has been contacted. No company is confirmed as willing to buy from ASTRION.

## Prospect register: MSP / IT service providers

### Priority candidates for further desk research (not approved outreach)

| Company | Market | Public evidence / current stack | Observable unresolved gap or adjacent workflow hypothesis | Fit |
|---|---|---|---|---|
| Community Technology Services (CTS) — https://cts.tech/ | United States | ConnectWise AI Agents documented across service boards; 9-person team, ~200 tickets/day, many device alerts. Vendor case study. Grade B. | Founder publicly described future wishlist: duplicate-ticket merging, ticket closure where appropriate, workflow triggers, and extending agents into opportunities. Strong signal for adjacent workflow discovery; avoid duplicating current triage. | High |
| InsITe Business Solutions — https://trustedinsite.com/ | North America | ConnectWise AI Agents; 10–50 employees; triage/dispatch. Grade B. | Leadership identifies deeper reporting, data quality and operational pattern use as next phase. Potential service-quality / reporting implementation. | High |
| Starport Managed Services — https://starport.ca/ | Canada | ConnectWise AI Agents; 50–200 employees; pilot reported 40% faster average resolution and lower Tier 1 escalations. Grade B. | Case study says insights/reporting layer remains underused and adoption/quality feedback loops still need active management. Potential data-quality and service intelligence project. | Medium-high |
| Modo Networks — https://modonetworks.com/ | United States | ConnectWise AI Agents; 11–50 employees; 6,000+ tickets/month, QA cycle reportedly 30%+ faster. Grade B. | Leadership describes future need for pattern recognition across apparently unrelated tickets and better knowledge/process upkeep. Potential cross-ticket insight and documentation QA. | Medium-high |
| RealBytes — https://realbytes.com.au/ | Australia | ConnectWise AI Agents; 11–50 employees; 2,000 monthly tickets/alerts; AI used across help desk/SOC/NOC boards. Grade B. | Company says self-service password reset workflows are a future goal, not a demonstrated result. Potential controlled self-service design or documentation workflow. | Medium-high |
| Allevia Technology — https://www.alleviatechnology.com/ | North America | ConnectWise AI Agents touch help-desk board tickets; 11–50 employees; company-wide ~35 technicians. Grade B. | Documentation structure and cross-team scheduling/dispatch trade-offs remain in active refinement. Potential SOP/data-quality and operational exception layer. | Medium |
| TLC Tech — https://www.tlctech.com/ | United States | ConnectWise AI Agents, PSA/RMM integration; ~20 service-delivery staff; >4,000 tickets/month; had previously maintained a homegrown AI model. Grade B. | Mature automation may mean low fit for basic ticket work. Possible billing exceptions, onboarding/offboarding or custom reporting only if a distinct gap is confirmed. | Low-medium |
| System Protection Partners — https://sppit.com/ | North America | ConnectWise AI Agents; 11–50 employees; service-desk workflows and knowledge-base drafting. Grade B. | Public case study notes continued SOP tuning, knowledge loop and proactive/predictive service goals. Potential documentation QA / operational insight. | Medium |
| Interware — https://interware.ca/ | Canada | ConnectWise AI Agents; 10 service-desk technicians, 2,500 endpoints; AI triage, alert filtering and nightly/weekly service summaries. Grade B. | Core triage and reporting appear already addressed. Investigate only billing reconciliation, customer onboarding or exceptions outside PSA. | Low-medium |
| Rummage Technical / RTUC — https://www.rtuc.au/ | Australia | ConnectWise AI Agents for triage, dispatch and summaries; vendor-reported 50+ hours/week saved. Company now also appears as RTUC in its public materials. Grade B. | Core target workflow appears substantially automated. Need evidence of another unserved operational problem before qualification. | Low |
| Intech Hawaii — https://www.intech-hawaii.com/ | United States | ConnectWise/zofiQ agents for ticket triage and Microsoft alert assignment. Grade B. | Potential recurring Microsoft tenant configuration / identity lifecycle process; verify if not already automated. | Medium-low |
| Fusion Computing — https://fusioncomputing.ca/ | Canada | ConnectWise AI Agents in managed security / outsourced IT; vendor case study reports 86% reduction in escalations. Grade B. | Current technician enablement is mature. Potential adjacent security evidence/reporting and client onboarding only if a clear gap is found. It is also a potential implementation competitor: it publicly markets AI enablement and published managed IT starting prices. | Low as buyer; high as competitor benchmark |
| XFER Communications — https://www.xfer.com/ | United States | Thread AI on ConnectWise; 28,000+ tickets touched in 2026 and ~100 managed clients per vendor case study. Grade B. | Existing AI service desk deployment is extensive. Possible cross-client reporting / workflow orchestration only if Thread/PSA does not cover it. | Low |
| Smart Dolphins — https://www.smartdolphins.com/ | Canada | Thread AI service desk; vendor case study reports 1,493 tickets auto-triaged over six months and ~50 managed clients. Grade B. Company now publicly advertises AI Readiness Services. | Core ticket triage is addressed. Explore client onboarding, knowledge quality, reporting or customer success administration only. AI readiness offering makes it more likely a channel/competitor than a buyer. | Low |
| GCIT — https://gcit.com.au/ | Australia | Public first-party report describes seven months of AI use, an in-house AI coworker, and measurable service desk operations. Grade B/C (self-developed system; spend amount not public). | Potential service-quality measurement, safe integration and operational governance, but the company is technically advanced and may build internally. | Low-medium |
| LeafTech Consulting — https://www.leaftechit.com/ | United States | Pax8 case study documents Microsoft Copilot deployment and use across ticket triage, documentation and client follow-up. Grade B. | Strong AI maturity; possible customer-facing AI adoption enablement for LeafTech's SMB clients, but this is a partnership/competitor possibility rather than an obvious direct buyer. | Low |
| Sherweb — https://www.sherweb.com/ | Canada | Microsoft Customer Zero case study describes broad active AI-agent deployment and an AI adoption programme across MSP partner ecosystem. Grade B. | Large, advanced channel business; not an initial SME buyer. Potential future channel/partner, not first-customer target. | Low |
| blueAPACHE — https://www.blueapache.com/ | Australia | Public reporting describes customer adoption of Microsoft E7 capabilities including Copilot/agentic AI and blueAPACHE's AI/security practice. Grade C/B; direct internal paid spend not confirmed. | Mid-market/enterprise partner; not ideal initial small-buyer profile. Potential future channel/partner. | Low |
| Mangano IT — https://manganoit.com.au/ | Australia | ConnectWise case study describes AI/automation-first onboarding/offboarding workflows built on ConnectWise platform. Grade B. Company profile indicates 11–50 employees. | Onboarding/offboarding is already a developed capability here; do not pitch the same solution. Potential peer/benchmark or channel partner only. | Low |
| Infinity Group — https://www.infinitygroup.co.uk/ | United Kingdom | Microsoft partner story documents Copilot Studio, Microsoft 365 Copilot and Dynamics AI agents, with reported automation outcomes. Grade B. | Larger, highly capable Microsoft partner. More likely competitor/channel partner than small first customer. | Low |

## Additional evidence that changes prospect ranking

- CTS is a genuinely small business (nine employees) and the public vendor case study describes operational wishes beyond current ticket triage. It is the most promising named account for a future discovery interview, but its wish list is partly within the existing ConnectWise roadmap; validate gaps before offering anything.
- InsITe's leadership explicitly identifies deeper reporting, data quality and operational patterns as next steps. This is the clearest service-intelligence discovery hypothesis.
- Starport's own case-study narrative identifies an underused insights layer and ongoing quality/adoption work. It is larger (51–200 employees) and likely has more sophisticated procurement.
- Modo's public story identifies cross-ticket pattern recognition as a future direction, but it may be a roadmap feature of the incumbent platform.
- Fusion Computing is a direct competitor benchmark, not an obvious buyer: its official materials state it serves Canadian businesses usually with 10–150 employees, offers AI enablement, and publishes starting prices of CAD $185 per user/month for fully managed IT and CAD $160 per user/month for co-managed IT. Do not pitch it a generic AI implementation service.
- Smart Dolphins now offers AI Readiness Services, another competitor/channel signal rather than a straightforward customer lead.
- Rummage Technical is also identified as RTUC in its current official contact materials; the older Rummage brand/domain should not be used as the current primary company URL.

## Strongest evidence and source links

1. ConnectWise partner success story directory (source index for multiple named MSPs): https://www.connectwise.com/case-studies
2. Community Technology Services: https://www.connectwise.com/case-studies/community-technology-services
3. InsITe: https://www.connectwise.com/case-studies/insite
4. Starport: https://www.connectwise.com/case-studies/starport
5. Modo Networks: https://www.connectwise.com/case-studies/modo-networks
6. RealBytes: https://www.connectwise.com/case-studies/realbytes
7. Allevia Technology: https://www.connectwise.com/case-studies/allevia-technology-2
8. System Protection Partners: https://www.connectwise.com/case-studies/system-protection-partners
9. Interware: https://www.connectwise.com/case-studies/interware
10. TLC Tech: https://www.connectwise.com/case-studies/tlc-tech
11. Rummage Technical / RTUC: https://www.connectwise.com/case-studies/rummage-technical
12. Intech Hawaii: https://www.connectwise.com/case-studies/intech-hawaii
13. Fusion Computing: https://www.connectwise.com/case-studies/fusion-computing-2
14. XFER Communications / Thread: https://www.getthread.com/how-xfer-communications-put-threads-ai-on-28000-tickets
15. Smart Dolphins / Thread: https://www.getthread.com/how-smart-dolphins-used-an-ai-service-desk-make-it-support-more-human
16. GCIT first-party operating report: https://gcit.com.au/ai-for-msps-seven-months-of-data/
17. LeafTech / Pax8: https://www.pax8.com/en-us/case-study/customer-zero-an-msp-takes-on-ai-first/
18. Sherweb / Microsoft: https://partner.microsoft.com/nb-no/case-studies/sherweb
19. blueAPACHE / ARN: https://www.arnnet.com.au/article/4176612/blueapaches-push-to-bring-agentic-ai-to-mid-markets-and-smbs-pays-off.html
20. Mangano IT: https://www.connectwise.com/case-studies/mangano-it-2
21. Infinity Group / Microsoft partner story: https://microsoftpartners.microsoft.com/abs/Individual-Partner-Success-Story?title=Customer+Zero%3A+Infinity+Group+uses+agents+to+drive+40%25+growth+in+12+months
22. Fusion Computing current official service and pricing evidence: https://fusioncomputing.ca/
23. Smart Dolphins current AI-readiness offering: https://www.smartdolphins.com/
24. Mangano IT current official service page: https://manganoit.com.au/our-services/it-managed-services/
25. XFER official site: https://www.xfer.com/
26. Intech Hawaii official listing: https://www.aiahonolulu.org/allied_members/intech-hawaii/
27. Applied Agents anonymized 45-person MSP case study (benchmark only; not a named prospect): https://appliedagents.co/work/msp-support-triage-agent

## Commercial interpretation

### Do not target the whole list equally
The highest-value prospects are not necessarily the most AI-mature. Existing AI spend raises budget probability, but when their exact workflow is already automated, incremental opportunity falls. The strongest shortlist from this public evidence is:
- Community Technology Services: adjacent workflow wish-list explicitly stated by founder.
- InsITe: reporting and data-quality roadmap explicitly stated by operations leadership.
- Starport: service insight/reporting layer explicitly described as underused.
- Modo Networks: cross-ticket pattern recognition and knowledge/process upkeep are explicit future needs.
- RealBytes: self-service password reset workflow identified as future direction.
- Allevia Technology: documentation quality and cross-team scheduling issues still being tuned.

This is a research shortlist, not a statement that these companies are open to buying.

### Candidate first offer
**MSP Workflow Gap Audit + One Controlled Automation**
- Fixed-scope assessment of one workflow outside the automation they already own.
- Read-only discovery first; no privileged access in initial audit.
- Map systems, handoffs, exceptions, human approvals and failure paths.
- Implement one low-risk workflow with human approval (e.g. client onboarding checklist orchestration, quote-request completeness, or service report preparation).
- Baseline and report measurable outcome: admin minutes/case, cycle time, error/rework rate, missed handoffs, or reporting preparation time.
- No autonomous changes to client environments, security settings, access rights, invoices or external messages.
- Offer price must be tested in interviews; do not anchor to the $16k custom-agent case study as a normal price.

## Statistical and econometric status

- Named companies with public AI/agent deployment evidence in this register: 20.
- A/B/C/D grade assignment is evidence classification, not a probability of purchase.
- No denominator exists for all MSPs in each country; this is a selected case-study sample with strong vendor-publication bias.
- Therefore no sector adoption rate, conversion probability, TAM, or causal effect can be estimated from this list.
- The list is not representative and should not be used to infer that 20/20 MSPs pay for AI.
- A valid predictive dataset must collect, per firm: company size, country, vertical, software stack, actual paid-AI evidence type, workflow pain frequency, measurable economic loss, buyer access, current vendor coverage, and observed response/meeting/proposal/pilot outcomes.
- Future validation design: stratify verified paid AI evidence vs AI use with payment unknown vs no public AI evidence/high pain. Use identical offer, price, channel, and effort. Update Beta-Binomial funnel rates as outcomes accrue; do not fit multivariable regression until sample size and event counts justify it.

## Decision and next steps

1. Do not declare MSPs the final winning segment yet.
2. Conduct a second public-evidence pass on 20–30 smaller independent MSPs with no public AI-agent case study but visible high ticket volume / Microsoft stack / operations hiring, to build a high-pain comparison cohort. Do not call their AI spend verified.
3. Research one adjacent sector in parallel (recruitment agencies or B2B suppliers) using the same firm-level evidence schema, so the MSP hypothesis can lose if evidence is weaker.
4. Verify each shortlisted company's current size, country, buyer role, software stack, and whether the stated gap is still open.
5. Complete Tunisia-side payment feasibility before proposing any paid pilot.
6. Founder approval is required before any outreach, interview scheduling, CRM import, or customer contact.

## Guardrails
No outreach, email, calls, CRM imports, payments, credentials, or legal commitments. Public case studies are vendor-selected and may be promotional. No prospect is represented as having expressed interest in ASTRION.
