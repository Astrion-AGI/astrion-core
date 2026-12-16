# ASTRION — Execution Plan (16 December 2026)

**Status:** Active working plan  
**North-star:** Earn revenue with a narrow, useful AI workflow; reinvest learning and profits into responsible AI research.  
**Current product hypothesis:** A bilingual English/French sales-enquiry copilot for small service businesses.

## 1. What is true today

- ASTRION is an early-stage project, not an established AI company with proven traction.
- The first product is a hypothesis, not a validated market choice.
- Two initial customer segments are under consideration: home/property services and small B2B service providers.
- The MVP should capture an enquiry, identify known facts and missing details, draft a reply, prepare a user-priced quotation, and track a follow-up.
- External messages must remain human-approved. No autonomous sending in v0.1.
- HubSpot is connected, but its existing sample contact and sample deal are demonstration records, not ASTRION prospects.

## 2. Strategic decisions

1. **Do not build a generic chatbot.** Focus on the enquiry-to-quote-to-follow-up workflow.
2. **Do not choose a niche by intuition.** Compare both segments through interviews and observed workflows.
3. **Do not integrate expensive model APIs yet.** Validate the workflow with a clearly labelled deterministic prototype first.
4. **Do not collect real customer data in an unsecured prototype.** Use fictional or properly redacted examples until authentication, tenant isolation, and deletion/export controls exist.
5. **Do not promise business outcomes.** Measure time-to-quote, follow-up completion, usefulness, and willingness to pay in pilots.

## 3. First 30-day execution sequence

### Workstream A — Customer discovery
- Build a list of 30 reachable businesses across the two candidate segments.
- Conduct 10–15 short owner/manager interviews.
- Ask about the last real enquiry, quote preparation, delays, missed follow-ups, current tools, and costs.
- Seek permission to observe one redacted workflow.
- Score each segment on pain frequency, cost of the problem, buyer access, workflow repetition, and willingness to pilot.
- Publish a segment decision memo. Do not build niche-specific features before this decision.

### Workstream B — Product and prototype
- Demonstrate one fictional enquiry from intake through qualification, bilingual reply, editable quote, and reminder.
- Clearly label simulated AI and sample data.
- Test mobile usability and deterministic quote arithmetic.
- Track usability issues and task completion.
- Keep all outbound communications as drafts requiring user approval.

### Workstream C — Commercial readiness
- Define a pilot offer only after discovery confirms the problem.
- Test a simple monthly price and a time-limited supervised pilot; do not finalize pricing from competitor list prices alone.
- Create a landing-page waitlist/contact path with a clear privacy notice before collecting prospect details.
- Record qualified prospects and next actions in HubSpot only after the CRM structure is approved.

### Workstream D — Engineering and safety
- Keep secrets out of Git and frontend code.
- Before real customer data: implement authentication, tenant isolation, server-side authorization, data minimization, deletion/export, and basic audit logging.
- Add structured output validation, prompt-injection defenses, usage limits, and cost monitoring before a real model API.
- Review security and privacy before any public pilot.

## 4. Segment scoring rubric

Score each segment from 1 (weak) to 5 (strong). Record evidence and confidence beside every score.

| Criterion | Weight |
|---|---:|
| Problem occurs frequently | 25% |
| Cost of slow/missed handling | 25% |
| Workflow is repeatable and productizable | 20% |
| Buyers are reachable for pilots | 15% |
| Willingness to pay is evidenced | 15% |

A high score based only on assumptions is not sufficient. Interviews and observed workflows must support the decision.

## 5. Proposed initial pilot metrics

- Time from enquiry intake to first usable reply draft.
- Time to produce a complete quote draft.
- Percentage of required qualification fields correctly captured.
- Missing information correctly flagged (not invented).
- Follow-ups completed by their due date.
- User rating of draft usefulness.
- Pilot conversion and stated willingness to pay.

Record baseline before the pilot. Report results with sample size and limitations.

## 6. Weekly operating cadence

- **Monday:** choose the week's measurable outcomes and owners.
- **Wednesday:** review customer evidence, prototype blockers, and risks.
- **Friday:** publish a short decision log: shipped, learned, blocked, next.
- Every task must have an owner, due date, status, and evidence of completion.

## 7. Immediate next actions

1. Prepare a 30-business prospecting list, split across the two segments.
2. Conduct the first five discovery interviews.
3. Run a five-minute prototype walkthrough with fictional data.
4. Record objections and workflow gaps.
5. Decide whether to continue, narrow, or change the initial product hypothesis based on evidence.

## 8. Decision log

| Date | Decision | Rationale | Status |
|---|---|---|---|
| 2026-12-16 | Prioritize enquiry-to-quote workflow over generic chatbot | More specific value proposition and measurable business process | Working hypothesis |
| 2026-12-16 | Compare home/property services with small B2B services | Market segment not yet validated | In progress |
| 2026-12-16 | Keep English and French as MVP languages | Initial product requirement | Planned |
| 2026-12-16 | Require human approval before external communication | Reduce operational and trust risk | MVP requirement |
