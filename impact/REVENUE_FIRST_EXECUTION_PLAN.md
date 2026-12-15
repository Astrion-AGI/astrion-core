# ASTRION — Revenue-First Execution Plan

**Version:** 1.0  
**Decision date:** 15 December 2026  
**Founder constraints:** USD 0–20/month infrastructure; revenue first  
**Status:** Active execution plan; milestones are targets, not completed results

## North-star objective

Obtain evidence that one narrowly defined group of small service businesses will use and pay for ASTRION's enquiry-to-quote workflow. Keep costs near zero until that evidence exists.

## Workstream priorities

### P0 — Customer discovery and sales (ATLAS + PULSE)
- Interview 10–15 owner/managers across home/property services and small B2B services.
- Ask about recent enquiries, quote preparation, follow-up failures, existing tools and actual costs.
- Observe the workflow with redacted or fictional examples.
- Compare pain frequency, buyer access, workflow repetition and willingness to pilot.
- Select one beachhead only when evidence supports it.
- Target gate: at least 5/10 interviews confirm frequent costly pain and at least 3 agree to a hands-on pilot. These are proposed thresholds, not results.

### P0 — Demo quality and product focus (NOVA)
- Make the five-minute demo reliable on mobile and desktop.
- Ensure English/French parity for every visible workflow.
- Make sample/simulated data unmistakable.
- Show source facts, missing information and editable drafts.
- Keep the demo focused on enquiry → qualification → reply draft → quote draft → follow-up.
- Remove or defer features that do not help a buyer understand or test this workflow.

### P0 — Reliability and engineering (FORGE)
- Maintain deterministic quote arithmetic and automated tests.
- Add test coverage for input validation, currency precision, invalid values and edge cases.
- Fix prototype defects discovered through a documented browser/device QA pass.
- Do not start a paid backend or AI integration before a pilot requirement is verified.
- Keep architecture vendor-neutral and code changes small and reversible.

### P0 — Trust and privacy (SENTINEL)
- Keep real customer data out of the prototype.
- Create a concise pilot consent and data-handling checklist.
- Review privacy, deletion/export and retention requirements before backend onboarding.
- Block release on critical security or privacy issues.
- Require human approval for all external messages and quotations.

### P0 — Financial discipline (LEDGER)
- Track every recurring and variable cost.
- Maintain a zero-cost validation phase where possible.
- Alert before any spend would exceed USD 20/month.
- Model break-even only after hosting, AI, payment, tax and support costs are known.
- No paid commitments without founder approval.

### P1 — AI research (FORGE + SENTINEL)
- Research structured extraction and grounded drafting using synthetic examples.
- Compare candidate models only when there is a concrete workflow benchmark.
- Evaluate factual accuracy, missing-field detection, bilingual quality, latency and cost.
- Do not train a foundation model or claim AGI progress from this product work.
- Keep research directly connected to customer value and future humanitarian applications.

## 30-day sequence

### Days 1–7: Evidence before expansion
- Prepare a consistent interview script and anonymized evidence log.
- Recruit first 5 interviewees.
- Run competitor workflow comparisons using the same fictional enquiry.
- Complete a mobile/desktop prototype QA pass.
- Publish a short findings memo with evidence and confidence.

### Days 8–14: Segment decision
- Complete 10–15 interviews if recruitment allows.
- Compare the two candidate segments against the same criteria.
- Choose one segment, or explicitly reject both if evidence is weak.
- Refine the demo around the chosen segment's actual workflow.
- Draft a pilot offer with scope, duration, success metrics and data boundaries.

### Days 15–21: Supervised pilot recruitment
- Demonstrate the workflow to qualified prospects.
- Seek at least 3 pilot commitments.
- Record objections, requested changes and willingness-to-pay signals.
- Do not promise integrations, automation or AI capabilities that are not implemented.
- Continue with synthetic data until consent and security requirements are satisfied.

### Days 22–30: Pilot readiness decision
- If demand is real, compare low-cost backend/auth/database options using current terms.
- Implement only the minimum secure backend needed for the agreed pilot.
- If demand is not real, revise the segment or problem before spending.
- Produce a go / revise / stop memo with evidence, risks and costs.

## Weekly operating rhythm

- Monday: choose the single highest-value customer or product bottleneck.
- Midweek: review evidence, working demo and defects.
- Friday: publish a concise scorecard—interviews, pilot commitments, product completion, quality issues, cost, risks and next decision.
- Every role reports evidence and blockers to ORCHESTRATOR. These are documented agent roles, not independent background-running agents.

## Commercial guardrails

- Do not choose a final price before customer-value discovery.
- Test willingness to pay with a concrete offer, not compliments or survey intent alone.
- Prefer a simple, understandable pilot and subscription model if evidence supports it.
- Never represent pilot interest as revenue, or a prototype as a production service.
- Do not claim productivity gains until baseline and pilot measurements support them.

## Humanitarian mission connection

The near-term product must first become useful and financially sustainable. In parallel, maintain a small research backlog on accessible bilingual AI, low-bandwidth interfaces and responsible knowledge support. Any future humanitarian deployment must be evaluated with affected communities, local partners, measurable outcomes and safeguards—not assumed to be beneficial.

## Current status snapshot

- Prototype: exists; static and simulated.
- Quote calculator: automated tests have passed in GitHub Actions; this does not certify the full application.
- Customer interviews: not yet completed.
- Pilot customers/revenue: none verified.
- Production backend/authentication: not implemented.
- AI provider integration: not implemented.
- Infrastructure spend: no new spend approved by this plan.
