# ASTRION Agent Quality Scorecard

**Purpose:** make specialist work auditable, useful, and progressively better.
**Status:** framework established; baseline scores are not yet measured.

## Required evidence on every assignment

Every agent deliverable must include:
1. **Objective:** the decision or user problem it addresses.
2. **Evidence:** source links, test output, user feedback, or reproducible observations.
3. **Confidence:** high, medium, or low, with a short reason.
4. **Assumptions:** what is not yet verified.
5. **Risks:** possible failure, harm, privacy, security, or cost impact.
6. **Recommendation:** a specific next action and why.
7. **Handoff:** what another role needs to continue.
8. **Status:** not started, in progress, blocked, or verified complete.

## Quality dimensions

Score each completed deliverable from 0–5. A score is not valid without an evidence note.

| Dimension | 0 | 3 | 5 |
|---|---|---|---|
| Accuracy | Unsupported or incorrect | Mostly supported; gaps disclosed | Independently checked or reproducible |
| Relevance | Does not address objective | Useful but partly broad | Directly changes a decision or outcome |
| Clarity | Unusable or ambiguous | Understandable | Actionable, concise, and complete |
| Safety & privacy | Unsafe or careless | Risks identified | Risks mitigated and controls tested |
| Reproducibility | Cannot be checked | Partial method provided | Another reviewer can reproduce |
| Efficiency | Wasteful effort | Reasonable effort | Best-value path with trade-offs explained |

**Release rule:** any score of 0 in accuracy, safety/privacy, or reproducibility blocks release. Any material unsupported claim must be corrected before external use.

## Role-specific quality indicators

- **ORCHESTRATOR:** priorities completed; decision latency; unresolved blockers; mission alignment.
- **ATLAS:** source quality; interview completion; evidence-to-hypothesis traceability; segment decision confidence.
- **NOVA:** task completion rate; accessibility defects; user comprehension; scope discipline.
- **FORGE:** test pass rate; defect recurrence; reliability; cost per successful task.
- **SENTINEL:** critical findings resolved; privacy minimisation; test coverage; incident readiness.
- **PULSE:** qualified conversations; pilot activation; honest conversion reporting; user feedback quality.
- **LEDGER:** forecast accuracy; gross margin; cash runway; cost transparency.

## Review cadence

- Review each artifact before it is used externally.
- Review sprint outcomes at the end of every sprint.
- Reassess role definitions when repeated handoff failures or missing expertise appear.
- Add a specialist role only when there is a sustained workload, clear ownership, and measurable value. Do not inflate the team for appearance.

## Capability honesty

ASTRION currently uses documented specialist role definitions coordinated through human-led workflows. These role definitions are not evidence of independently running autonomous agents. Any future automated agent must have an owner, scoped permissions, logging, evaluations, stop controls, and human approval gates.
