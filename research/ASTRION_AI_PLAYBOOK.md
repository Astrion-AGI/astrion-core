# ASTRION AI Playbook — Adapted Lessons from Proven AI Systems

Status: adopted operating design; implementation is staged and budget-constrained.
Last updated: 2026-12-20

## Executive decision

ASTRION will borrow proven methods from successful AI-for-science and business-AI systems, but will not copy proprietary models, code, branding, or unsupported performance claims.

The operating principle is:

**Define a valuable problem → build the smallest useful system → evaluate against evidence → deploy with human control → capture outcomes → improve the next version.**

ASTRION has two mutually reinforcing tracks:

1. **Commercial intelligence:** deliver measurable business value and earn revenue first.
2. **E.V.O. research:** improve the reliability, efficiency, reasoning workflow, and evaluation of ASTRION's own AI-enabled systems.

Commercial revenue, customer-approved feedback, and carefully governed research results can inform future development. Customer data must not automatically become model-training data.

## 1. Proven patterns and what ASTRION adopts

### AlphaEvolve — proposal, evaluator, selection, iteration
Source: https://deepmind.google/blog/alphaevolve-a-gemini-powered-coding-agent-for-designing-advanced-algorithms/

Observed pattern: generate candidate algorithms, score them with objective evaluators, retain promising candidates, and iterate. Google reports deployment in parts of its infrastructure; reported gains are specific to its systems and must not be assumed for ASTRION.

ASTRION adoption:
- Every improvement proposal must identify the exact objective and a measurable evaluator before implementation.
- Keep a known-good baseline.
- Generate alternatives only where a deterministic or independently reviewable test exists.
- Run tests and compare candidates with the baseline.
- Preserve the best verified version; reject regressions.
- No automatic production deployment or self-modifying live system.

### GNoME — active learning and feedback from higher-quality evidence
Source: https://deepmind.google/blog/millions-of-new-materials-discovered-with-deep-learning/

Observed pattern: generate predictions, validate them with a more reliable method, and feed verified results back into the research process. The project reports external laboratory synthesis of some predicted materials.

ASTRION adoption:
- Distinguish model-generated hypotheses from verified observations.
- Prefer external ground truth, customer-confirmed outcomes, tests, or expert review over model confidence.
- Record provenance, method, uncertainty, and validation status.
- Reuse only data that is lawful, consented, appropriately redacted, and approved for the stated purpose.

### AlphaFold — domain-specific systems and calibrated confidence
Sources:
- https://www.nature.com/articles/s41586-021-03819-2
- https://www.nature.com/articles/s41592-023-02087-4

Observed pattern: focus on a difficult, well-defined domain problem; build domain-specific methods and confidence measures; make predictions useful to experts. Follow-up research cautions that predictions do not replace experimental evidence.

ASTRION adoption:
- Build narrow workflow intelligence before attempting a general-purpose autonomous assistant.
- Show evidence and uncertainty alongside recommendations.
- Keep expert/customer validation in workflows where mistakes matter.
- Never present a prediction as a verified fact.

### Business AI workflow deployments — redesign the workflow, not just add a chatbot
Sources:
- https://cdn.openai.com/pdf/7ef17d82-96bf-4dd1-9df2-228f7f377a29/the-state-of-enterprise-ai_2025-report.pdf
- https://adoption.microsoft.com/en-us/agent-transformation-stories/ltm/
- https://www.bcg.com/assets/2025/executive-perspectives-unlocking-impact-from-agentic-ai-in-customer-service-23-september.pdf

Observed pattern: connect AI to trusted company knowledge and existing systems, assist staff through a complete workflow, and measure outcomes such as resolution, time, quality, and customer experience. Vendor case studies are directional evidence, not guarantees or independent proof.

ASTRION adoption:
- Start with one painful workflow and one customer segment.
- Integrate with the customer's existing approved tools where possible.
- Measure baseline and after-state using agreed definitions.
- Use human approval for customer-facing messages, quotations, money, and consequential actions.
- Sell an outcome-oriented service, not vague claims about AI.

### MLR-Bench — scientific rigor for AI agents
Source: https://proceedings.neurips.cc/paper_files/paper/2025/hash/ab8dd000d6f87f40061a73f8bca7fae4-Abstract-Datasets_and_Benchmarks_Track.html

Observed pattern: evaluate research agents at each stage and end-to-end. The study found that coherent-looking reports can contain invalid or fabricated experiments.

ASTRION adoption:
- Separate research question, hypothesis, method, experiment, result, interpretation, and conclusion.
- Require reproducible artifacts for computational claims.
- Never count an experiment as successful merely because an AI agent says it succeeded.
- Require independent checks for high-impact claims.

## 2. ASTRION reference architecture

### A. Problem and opportunity intelligence
Inputs: public evidence, customer interviews, workflow observations, and consented operational data.

Outputs:
- Problem statement and affected user
- Frequency, severity, and current workaround
- Economic impact and willingness-to-pay evidence
- Market size assumptions with source and uncertainty
- Candidate intervention and disconfirming evidence

Rule: rank opportunities by evidence, customer urgency, deliverability, and expected value—not by novelty alone.

### B. Specialist workflow roles
The existing specialist-agent charter remains a coordinated workflow, not a claim that independent autonomous agents are already deployed:
- Central Intelligence: priorities, decisions, evidence ledger
- Global Economics: market sizing, pricing, competitive structure
- Human Problem Intelligence: user research and problem validation
- Commercial Operations: qualification, workflow mapping, pilot delivery
- Applied AI Engineering: product architecture, integrations, testing
- E.V.O. Research: evaluation methods, reproducibility, model/system improvement
- Quality and Safety: privacy, reliability, risk and release gates

Each work item must have one accountable owner role, an input, a deliverable, a quality test, and a status.

### C. Evidence and memory layer
Use the existing GitHub and Supabase foundation rather than rebuilding it.

Every material record should capture:
- Stable record ID and tenant/workspace
- Claim or observation
- Source/provenance and timestamp
- Evidence type: public source, customer-reported, measured, model-generated, or inferred
- Confidence/uncertainty and limitations
- Validation state: unverified, corroborated, tested, rejected
- Consent and permitted-use status where personal/customer data is involved
- Related decision, experiment, product version, and outcome

Never mix tenant data. Do not use one customer's confidential data to benefit another customer.

### D. Model and tool gateway
Keep the existing provider-neutral gateway and mock fallback. Add providers only when there is a lawful, approved, affordable reason.

Required behavior:
- Model/provider is replaceable.
- Mock output is visibly identified as mock.
- Every call has a purpose, input scope, output schema, and failure path.
- Minimize sensitive input; redact by default.
- Log metadata needed for evaluation without retaining unnecessary private content.
- Enforce usage limits and cost ceilings before enabling any paid service.

### E. Evaluation and controlled improvement loop
For every feature or research experiment:
1. Define the baseline and success metric.
2. Create representative test cases, including difficult and adversarial cases.
3. Record expected behavior and unacceptable failure modes.
4. Run the candidate against the same tests.
5. Compare quality, latency, reliability, and cost.
6. Have a human review ambiguous or high-impact outputs.
7. Promote only if the candidate passes all release gates.
8. Keep rollback capability and record the decision.

No unverified self-training, automatic weight updates, or unsupervised production changes.

## 3. First applied commercial experiment

Priority remains first revenue, not building a broad platform.

Primary workflow hypothesis: enquiry-to-quote follow-up for owner-led service businesses. Challenger hypothesis: invoice exception resolution after ordinary reminders fail.

For the first pilot:
- Use one bounded workflow and one business.
- Start with synthetic or redacted records.
- Establish a baseline before intervention.
- Prepare drafts and next actions for human approval.
- Measure response time, completeness, overdue items, owner time, and customer-confirmed outcomes.
- Report zero or negative results honestly.
- Do not promise conversion lift or recovered revenue before measurement.

A customer pilot is not permission to use the customer's records for model training. Obtain separate explicit permission for any secondary research use.

## 4. E.V.O. research roadmap

### Stage 1 — reliable evaluation (now)
- Expand deterministic tests around the existing provider-neutral gateway, feedback records, retrieval and tenant isolation.
- Create a small, versioned evaluation set from synthetic examples.
- Track factuality, task completion, consistency, refusal/safety behavior, latency and cost.
- Record failures and regression tests.

### Stage 2 — retrieval and workflow intelligence
- Improve source-grounded retrieval and evidence citations.
- Test whether relevant context improves task outcomes over a no-retrieval baseline.
- Measure retrieval precision and answer faithfulness.
- Add language-specific evaluations for English and French first; Arabic when representative test data is ready.

### Stage 3 — controlled optimization
- Use an AlphaEvolve-inspired candidate/evaluator loop for deterministic code, prompts, routing rules and workflow policies.
- Preserve baseline versions and test every candidate.
- Optimize a multi-objective score: quality, reliability, latency, cost and safety.
- Require human approval before merging or deploying changes.

### Stage 4 — scientific research projects
- Select a narrow research question with accessible data and a reproducible baseline.
- Review relevant literature and identify what would count as new evidence.
- Reproduce baseline results before proposing modifications.
- Publish methods, limitations, negative results and artifacts where lawful.
- Do not claim scientific novelty without literature review and independent validation.

## 5. Scorecard

### Commercial
- Qualified customer conversations
- Confirmed frequency and cost of the problem
- Paid pilots and revenue actually collected
- Delivery time and gross margin
- Customer-confirmed outcome and retention
- Refunds, complaints, and unresolved failures

### Technical
- Task success against a fixed evaluation set
- Factual error and unsupported-claim rate
- Human correction / escalation rate
- Regression rate
- Latency and availability
- Cost per successfully completed task

### Research
- Reproducibility rate
- Baseline replication success
- Improvement over baseline with uncertainty
- Independent validation
- Negative results recorded
- Research artifacts and provenance completeness

### Safety and governance
- Privacy/security incidents
- Cross-tenant access tests
- Unauthorized external actions
- Human-review compliance
- Data retention and consent compliance

## 6. Non-negotiable constraints

- Zero spending before first revenue; no paid APIs, credits, subscriptions, datasets, or upgrades without explicit approval.
- Existing infrastructure and free/open resources first.
- Human approval for external messages, applications, contracts, financial actions, customer data access, and production changes.
- No fabricated results, customers, benchmarks, or scientific claims.
- No autonomous customer communications or consequential financial/legal actions.
- No use of private customer data for training without separate, explicit permission and appropriate safeguards.
- ASTRION is not currently a frontier model lab. This playbook is a staged operating design, not a claim that all components are implemented.

## 7. Immediate implementation sequence

1. Preserve this playbook as the shared strategy reference.
2. Map each principle to the existing E.V.O. code and tests; identify gaps rather than rebuilding.
3. Add a versioned synthetic evaluation dataset and baseline report.
4. Add experiment and decision records to the existing shared knowledge model only after schema review.
5. Run the first controlled evaluation on the current mock/provider-neutral path.
6. Apply the same measurement discipline to the first customer pilot.
7. Expand only when evidence, revenue, and available resources justify it.

## Decision

ASTRION adopts the methods, not the hype: narrow domain focus, objective evaluators, feedback from verified evidence, reproducible research, human oversight, workflow integration, and measured economic value. Commercial execution and E.V.O. improvement proceed together, with first revenue funding later research rather than speculative spending.
