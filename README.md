# ASTRION

**Beyond Intelligence. Beyond Limits.**

## Our north star
Build advanced, trustworthy AI that expands human opportunity and reduces suffering.

ASTRION aims to become a financially sustainable AI technology company and research organisation. Revenue funds independence, product development, research, safety, and—when the organisation is financially ready—evidence-based public-benefit projects addressing poverty, hunger, hardship, and unequal access to opportunity.

We measure leadership through demonstrated technical excellence, useful products, credible research, responsible deployment, and measurable human benefit—not slogans.

## First commercial product
**ASTRION Business Assistant** is our initial product hypothesis: a bilingual English/French copilot helping small service businesses qualify enquiries, prepare quotation drafts, and follow up consistently.

The first version is a prototype. Customer demand, pricing, and the best initial segment still require validation.

## Our operating model
- Specialist agent roles: strategy, market intelligence, product, engineering/research, safety, growth/partnerships, and finance.
- Human oversight for strategic, financial, legal, customer-facing, and production decisions.
- Evidence-first research; clear separation of facts, hypotheses, and decisions.
- Privacy, safety, accessibility, and affordability built into product requirements.
- Measurable quality criteria for agent work and supervised customer pilots.

## Governing charter
The [ASTRION Foundational Charter](governance/ASTRION_FOUNDATIONAL_CHARTER.md) is mandatory across every founder-requested ASTRION mission. It establishes Law Zero, Founder Ownership and Technological Independence, the Evolutionary Research Principle, Sustained Autonomous Work as a foundational organisational capability, and independent AI research through ANEL as a foundational pillar.

## Repository map
- `agents/` — agent team charter, operating principles, and quality scorecard
- `product/` — product specifications, market validation, pilot measurement, and tests
- `impact/` — human-impact mission, governance, and research directions
- `research/ASTRION_AI_PLAYBOOK.md` — adopted methods from successful business AI and AI-for-science systems
- `research/EVO_MULTI_MODEL_COLLABORATION.md` — provider-neutral collaboration protocol for OpenAI, Anthropic, xAI, Google and other model providers
- `prototype/` — early interactive product demo
- `payments/cassia/` — testnet-only USDT payment adapter scaffold and webhook verification tests
- `supabase/` — development-only authenticated API, tenant schema and row-level security scaffold
- `.github/workflows/` — automated quality checks

## Quality automation
The ASTRION quality workflow runs on pushes and pull requests. The latest main-branch run on 21 December 2026 ([50753875874](https://github.com/Astrion-AGI/astrion-core/actions/runs/50704796726)) passed six jobs: prototype source checks, Supabase API health/CORS and invalid-token smoke tests, deterministic quote tests, Cassia webhook tests, PostgreSQL tenant-isolation tests, and backend validation. A passing workflow is scoped evidence, not a full browser end-to-end test or security certification.

## Important status note
ASTRION is an early-stage project. We do not claim frontier-model capability, AGI, proven customer traction, or demonstrated humanitarian impact. These are ambitions to pursue through evidence, execution, and accountability. Agent role definitions currently describe a coordinated human-led workflow, not independently deployed autonomous agents.

## Start here
- [ASTRION Foundational Charter](governance/ASTRION_FOUNDATIONAL_CHARTER.md)
- [Canonical ASTRION Project Memory](ASTRION_PROJECT_MEMORY.md)
- [ASTRION AI Playbook](research/ASTRION_AI_PLAYBOOK.md)
- [E.V.O. Multi-Model Collaboration](research/EVO_MULTI_MODEL_COLLABORATION.md)
- [E.V.O. Dual-Track Architecture](EVO_ARCHITECTURE.md)
- [E.V.O. Local Prototype](evo/index.html)
- [Human Impact Charter](impact/HUMAN_IMPACT_CHARTER.md)
- [Execution Roadmap](impact/EXECUTION_ROADMAP.md)
- [Agent Team Charter](agents/TEAM_CHARTER.md)
- [Agent Quality Scorecard](agents/QUALITY_SCORECARD.md)
- [MVP Specification](product/MVP_SPEC.md)
- [Market Validation Plan](product/VALIDATION_PLAN.md)
- [Customer Discovery Interview Kit](product/INTERVIEW_KIT.md)
- [Supervised Pilot Scorecard](product/PILOT_SCORECARD.md)
- [Secure Backend Architecture](product/BACKEND_ARCHITECTURE.md)
- [Prototype QA Checklist](product/PROTOTYPE_QA.md)
- [Five-Minute Customer Demo Script](product/FIVE_MINUTE_CUSTOMER_DEMO_SCRIPT.md)
- [Project Completion and Release Gates](product/PROJECT_COMPLETION_AND_RELEASE_GATES.md)
- [Quote Calculator Tests](product/quote-calculator.test.mjs)
- [Interactive Prototype](prototype/index.html)
