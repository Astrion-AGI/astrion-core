# ASTRION Agent Implementation Roadmap

**Status:** Proposed execution plan. No autonomous multi-agent runtime is claimed to exist yet.
**Related design:** [GLOBAL_AGENT_OPERATING_MODEL.md](GLOBAL_AGENT_OPERATING_MODEL.md)

## Objective

Turn the agent operating model into a small, auditable system of specialist workflows. Build only the capabilities needed for the current product and scale the system as evidence and workload justify it.

## Architecture target

A future implementation should contain:

1. **Orchestrator:** receives a task, classifies it, checks permissions, selects a workflow, and tracks completion.
2. **Specialist workers:** bounded tasks with explicit input/output schemas, role instructions, and tool allowlists.
3. **Shared project memory:** version-controlled decisions, evidence, product specifications, and task records. Secrets and unnecessary personal data are excluded.
4. **Policy and approval layer:** blocks prohibited actions and pauses for founder approval at defined gates.
5. **Evaluation layer:** tests outputs against role-specific rubrics and deterministic checks.
6. **Audit trail:** records task ID, role, model/version, inputs or safe references, tool calls, outputs, approvals, errors, and timestamps, subject to data minimisation.
7. **Observability and recovery:** monitors latency, cost, failures, retries, timeouts, and safe cancellation.

## Phase 0 — Governance before autonomy

**Deliverables**
- Agent role registry with owner, purpose, allowed tools, prohibited actions, data classification, and escalation route.
- Task contract schema and standard work packet.
- Founder approval matrix.
- Evidence labels and source-record format.
- Threat model covering prompt injection, data leakage, tool misuse, cross-tenant access, and unsafe external actions.

**Acceptance criteria**
- Every workflow has one accountable owner.
- No worker can grant itself new permissions.
- External communication, spending, legal commitments, production releases, and sensitive-data access are approval-gated.
- Every completed task has an auditable status and artifact.

## Phase 1 — Human-supervised specialist workflows

**Build first**
- ORCHESTRATOR: task decomposition and status reporting.
- ATLAS: source-backed market/competitor briefs and interview synthesis.
- NOVA: requirements, acceptance criteria, and UX review.
- FORGE: code changes through branches and pull requests.
- SENTINEL + PROBE: independent checklist and test review.
- LEDGER: cost and pricing calculations using explicit assumptions.

**Acceptance criteria**
- Each workflow has an input contract, output format, failure path, and evaluation rubric.
- The orchestrator cannot merge code, publish claims, send customer messages, or spend money without approval.
- At least 20 representative test tasks are evaluated per workflow before routine use.
- Unsupported claims and missing citations are detectable and reported.

## Phase 2 — Product pilot readiness

Activate only capabilities relevant to the pilot:
- HELIX for data minimisation, retention, and access design.
- ORBIT for deployment, monitoring, backups, and rollback.
- COMPASS for jurisdiction-specific issue spotting and qualified legal review.
- ATLAS-ACCESS for English/French quality, accessible UX, and locale handling.
- PROBE for adversarial and regression testing.

**Acceptance criteria**
- Documented data flow and retention schedule.
- Tenant isolation and authorization tests pass.
- No secrets committed to source control.
- Error monitoring and rollback are demonstrated.
- Human review is required before any customer-facing quote or message is sent.
- Pilot users can report errors and request data deletion.

## Phase 3 — Research and ecosystem expansion

Only after product usage and operational evidence justify the investment:
- QUANT establishes reproducible AI experiments, benchmark suites, and model evaluation.
- IMPACT creates a measurable, community-informed impact programme.
- BRIDGE develops reviewed institutional and research partnerships.
- SIGNAL supports developer documentation and a responsible contribution process.

**Acceptance criteria**
- Research results are reproducible and limitations are published internally.
- Impact work has a baseline, outcome metric, and community safeguards.
- Partnership commitments have legal, security, and founder review.
- Open-source contributions have license, security, and maintenance review.

## Initial technical decisions to defer

Do not select a complex framework, model provider, vector database, cloud vendor, or multi-agent orchestration platform just because it is fashionable. First define workload, data sensitivity, expected volume, latency, budget, deployment constraints, and evaluation requirements. Prefer a simple modular implementation that can be replaced.

## Operating metrics

Track by workflow:
- Task success rate against a human-reviewed rubric.
- Critical error and unsupported-claim rate.
- Human correction and escalation rate.
- Median and tail latency.
- Cost per accepted task.
- Tool failure and retry rate.
- Privacy/security incidents.
- Founder approval time and blocked-action rate.

For the commercial product, also track customer task completion time, quote correction rate, lead response time, follow-up completion, user retention, and gross margin.

## Immediate next sprint

1. Keep PRs #1, #2, and #3 open for review; do not merge automatically.
2. Complete customer discovery before committing to production backend complexity.
3. Improve the enquiry-to-quote prototype around explicit unknowns, owner-approved catalogue data, and human approval.
4. Prepare a privacy-safe pilot using synthetic or redacted enquiries.
5. Establish a small evaluation set for extraction, clarification questions, bilingual drafting, and quote arithmetic.
6. Reassess agent runtime scope after the first supervised workflows have repeatable value.

## Stop conditions

Pause expansion if agent coordination costs exceed the time saved, if evaluation quality is poor, if the system cannot reliably enforce permissions, or if the product problem remains unvalidated. A smaller reliable workflow is preferable to a large unreliable agent network.
