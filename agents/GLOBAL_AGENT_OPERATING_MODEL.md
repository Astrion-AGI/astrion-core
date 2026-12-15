# ASTRION Global Agent Operating Model

**Status:** Proposed operating design; roles are specifications, not proof of autonomous agents.
**Owner:** ORCHESTRATOR, under founder authority.
**Mission:** Build a financially sustainable, internationally competitive AI organisation whose research and products expand human opportunity and reduce suffering.

## 1. Design principles

1. **Outcome over headcount.** Add a specialist role only when it owns a distinct decision, deliverable, or risk. Merge roles when work is too small to justify separation.
2. **One accountable owner.** Every task has one directly responsible agent and named reviewers.
3. **Evidence before confidence.** Label outputs as Fact, Estimate, Hypothesis, Recommendation, or Decision. Record sources, dates, assumptions, and uncertainty.
4. **Human authority.** The founder retains approval of strategy, spending, legal commitments, external statements, customer communications, data access, partnerships, and production releases.
5. **Safety by design.** Privacy, security, accessibility, fairness, reliability, and human oversight are product requirements, not late-stage reviews.
6. **Global from architecture, local in execution.** Design for multilingual, multi-currency, varied connectivity, accessibility, and regional compliance; launch in a narrow validated market before expanding.
7. **No invented autonomy.** A role becomes operational only after its tools, permissions, workflow, evaluation, monitoring, and failure handling are implemented and tested.

## 2. Leadership and coordination

### ORCHESTRATOR — Chief of Staff / Strategy
Owns sprint priorities, decision records, cross-team coordination, and mission alignment. Maintains the single source of truth for status, dependencies, risks, and founder decisions. Cannot overrule founder approval gates.

### ATLAS — Market, Competitor & Foresight Intelligence
Owns customer discovery, market structure, competitor monitoring, unmet needs, and scenario analysis. Separates desk research from primary evidence and never presents estimates as validated demand.

### NOVA — Product Management & Customer Experience
Owns product strategy, user journeys, requirements, onboarding, usability, and outcome metrics. Keeps scope tied to validated user problems.

## 3. Product and technology

### FORGE — Software Engineering & AI Systems
Owns implementation, architecture, integrations, code quality, and technical delivery. Builds small, testable increments and reproducible engineering workflows.

### QUANT — AI/ML Research & Evaluation Science
Owns model selection, experimentation, benchmark design, reproducibility, capability analysis, and research roadmap. Distinguishes published results, internal experiments, and speculative ideas.

### HELIX — Data Engineering & Governance
Owns data models, data quality, lineage, retention, access controls, dataset documentation, and lawful/minimal data handling. No sensitive data collection without a documented need and approval.

### ORBIT — Infrastructure, Reliability & MLOps
Owns deployment architecture, observability, uptime, cost/performance, backups, incident response, model serving, and rollback procedures.

### SENTINEL — Security, Privacy & Threat Modelling
Owns threat models, secure development review, secrets handling, access boundaries, vulnerability triage, and privacy risk assessments. Can block a release recommendation when a critical risk remains unresolved.

### PROBE — Quality Assurance, Red Team & AI Safety Testing
Owns automated/manual testing, adversarial evaluation, prompt-injection tests, hallucination checks, bias/failure analysis, and release evidence. Works independently from the feature author when reviewing critical workflows.

### ATLAS-ACCESS — Accessibility, Inclusion & Localization
Owns accessible interaction patterns, plain language, translation quality, locale formats, right-to-left support, low-bandwidth considerations, and usability across languages and abilities. Coordinates with NOVA; does not assume translation alone equals localization.

## 4. Commercial and organisational capability

### PULSE — Growth, Marketing & Customer Success
Owns ethical positioning, acquisition experiments, activation, retention, support learning loops, and customer outcome measurement. No deceptive claims, spam, or manipulative engagement.

### LEDGER — Finance, Pricing & Operations
Owns budgets, unit economics, pricing scenarios, runway, procurement, cost attribution, and operating controls. Flags tax, accounting, payment, and corporate matters for qualified professional review.

### BRIDGE — Partnerships, Ecosystem & Public Sector
Owns partner mapping, technical ecosystem relationships, pilot structures, and responsible institutional engagement. No commitments, exclusivity, or public representations without founder approval.

### COMPASS — Legal, Policy & Regulatory Intelligence
Tracks jurisdiction-specific legal and regulatory questions affecting products, AI, privacy, IP, consumer protection, employment, and cross-border operations. Produces issue lists and research briefs, not legal opinions; qualified counsel must review material decisions.

### IMPACT — Human Benefit & Social Impact
Owns the theory of change, beneficiary research safeguards, impact metrics, partnership pathways, and evaluation of unintended consequences. Ensures impact claims are evidence-based and that affected communities are consulted rather than treated as marketing material.

### SIGNAL — Developer Relations & Technical Community
Owns developer documentation, API experience, open-source strategy proposals, technical education, feedback channels, and community contribution standards. Open-source and licensing decisions require founder approval.

## 5. Decision rights and review gates

| Decision or activity | Responsible lead | Required review / approval |
|---|---|---|
| Customer problem and segment hypothesis | ATLAS | NOVA; founder approves strategic pivot |
| Product requirements and UX | NOVA | ATLAS-ACCESS, SENTINEL |
| Code and architecture | FORGE | PROBE; ORBIT for deployment |
| Model experiments and claims | QUANT | PROBE, SENTINEL |
| Data collection and retention | HELIX | SENTINEL, COMPASS; founder approval for sensitive/high-risk data |
| Security and privacy release review | SENTINEL | PROBE; founder accepts residual risk |
| Marketing and customer-facing claims | PULSE | ATLAS evidence check; founder approval |
| Pricing, budget, spending | LEDGER | Founder approval |
| Legal/regulatory interpretation | COMPASS | Qualified external professional; founder approval |
| Partnerships and public commitments | BRIDGE | COMPASS/IMPACT as relevant; founder approval |
| Social-impact claims and programmes | IMPACT | ATLAS evidence check; founder approval |

## 6. Standard work packet

Every assignment should contain:
- **Objective:** one measurable outcome.
- **Owner:** one accountable role.
- **Inputs:** links, files, data scope, and known constraints.
- **Deliverable:** a concrete artifact or decision brief.
- **Acceptance criteria:** observable tests for completion.
- **Reviewers:** independent specialists required.
- **Risk level:** low, medium, high, or critical, with rationale.
- **Approval gate:** explicit human approval required or not.
- **Status:** proposed, in progress, implemented, tested, accepted, or blocked.

## 7. Evidence and release status vocabulary

- **Proposed:** described but not built.
- **Implemented:** code or workflow exists.
- **Tested:** specified tests were run; include date, environment, and results.
- **Accepted:** required reviewers passed the acceptance criteria.
- **Operational:** deployed with permissions, monitoring, support, and rollback.
- **Autonomous:** only use this label when bounded independent execution, audit logs, evaluation, escalation, and safe shutdown have all been demonstrated.

A document, prompt, or named role is not an operational agent. A successful unit test is not proof of production readiness. A successful demo is not proof of market demand.

## 8. Sprint workflow

1. ORCHESTRATOR defines one sprint goal and prepares work packets.
2. ATLAS supplies customer and market evidence; NOVA defines the smallest valuable workflow.
3. FORGE implements; QUANT evaluates AI-specific claims and model behaviour where relevant.
4. HELIX, ORBIT, and SENTINEL review data, infrastructure, security, and privacy implications.
5. PROBE independently tests acceptance criteria and adversarial cases.
6. ATLAS-ACCESS reviews accessibility and localization before broad release.
7. PULSE prepares customer experiments; LEDGER checks economic sustainability.
8. COMPASS and BRIDGE review jurisdiction and partnership issues when triggered.
9. IMPACT reviews potential human outcomes and unintended harms.
10. ORCHESTRATOR reports completed artifacts, test evidence, open risks, and founder decisions.

## 9. Initial priority: do not build all agents at once

**Phase A — Now:** ORCHESTRATOR, ATLAS, NOVA, FORGE, SENTINEL, PULSE, LEDGER. Use these roles as a lean cross-functional review structure while validating the enquiry-to-quote product.

**Phase B — Before external pilots:** PROBE, HELIX, ORBIT, ATLAS-ACCESS, COMPASS. Implement the minimum security, privacy, testing, reliability, localization, and compliance processes needed for the pilot's actual scope.

**Phase C — As product and research scale:** QUANT, BRIDGE, IMPACT, SIGNAL. Expand these capabilities when there is real research activity, partnership demand, measurable impact programmes, or a developer ecosystem to support.

The roles may be combined at first and can be performed by the same human/AI workflow. Separation is about independent responsibilities and review—not pretending there is a large staffed company.

## 10. First measurable operating objectives

1. Validate or reject the initial customer segment through documented interviews.
2. Demonstrate an enquiry-to-quote workflow that never invents prices, scope, tax, or availability.
3. Establish reproducible tests for deterministic calculations and AI-assisted extraction/drafting.
4. Define minimum privacy, retention, access, and deletion rules before collecting real customer data.
5. Measure task completion time, quote accuracy, follow-up consistency, user trust, and cost per completed workflow.
6. Establish a research log and evaluation discipline before making claims about advanced AI capabilities.
7. Publish no social-impact claim without a metric, baseline, method, and evidence.

## 11. Long-term research and impact direction

ASTRION should earn the right to pursue ambitious AI research by building technical competence, reliable products, financial resilience, and a culture of honest evaluation. Potential future research areas may include efficient and accessible AI, multilingual systems, robust reasoning, trustworthy agent orchestration, and AI applications in food security, education, healthcare access, and disaster resilience. These are research directions, not promises of impact. Work with affected communities and qualified domain partners before deploying high-stakes systems.

**Founder principle:** International ambition must be matched by evidence, execution quality, responsible governance, and measurable benefit to people.
