# ASTRION E.V.O. — Architecture and Build Plan

Date: 19 December 2026. Status: first local prototype foundation. Decision: build Track A and Track B simultaneously.

## Product definition
E.V.O. is ASTRION's intelligence operating system: provider-neutral knowledge, orchestration, feedback and evaluation that improves human-AI work and creates a path to an independently operated AI system. It is not a claim that GPT-6 can be retrained through chat or that autonomous agents already exist.

## Track A — Collaboration intelligence
- Canonical project memory and decision ledger.
- Stable operating preferences and project instructions.
- Feedback commands: REMEMBER, WRONG, IMPROVE, SURPRISE ME, CHALLENGE.
- Reusable specialist task briefs and handoffs.
- Evaluation rubrics, correction history and regression checks.
- Exportable records to reduce dependence on any one chat platform.

## Track B — Independent intelligence
- Provider-neutral model gateway: generate(task, context, output_schema).
- Knowledge interface: search, read, write, cite.
- Orchestrator routes tasks to scoped specialist roles.
- Evaluation harness with golden test cases and regression checks.
- Audit log, cost/latency tracking, permissions and human approval gates.
- Begin with deterministic mock adapter; add a real model only after cost and privacy approval.

## Shared E.V.O. Core
Project facts and constraints; dated decisions and supersession; feedback; experiments; evaluations; agent roles/permissions; artifact references. Exportable source of truth.

## Logical architecture
Founder / ChatGPT collaboration <-> E.V.O. Core <-> independent E.V.O. application.
Core modules: Knowledge Store, Feedback & Evaluation, Decision Ledger, Orchestration Layer, Specialist Roles, Model Gateway. Model Gateway can connect to mock, local or hosted models.

## Build stages
0. Local-first browser console: record decisions, corrections, evaluations; JSON export/import; no credentials, real customer data or model calls.
1. Shared persistence: Supabase tables, authenticated identity, RLS, migration and tests, export/delete and audit events.
2. Independent model gateway: mock adapter, strict schema validation, prompt-injection boundaries, limits and fallback. Add one model only after budget/privacy review.
3. Scoped agents: task-specific context, tool allowlists, read/write permissions, human approval for side effects, max-step/token/cost limits and stop switch.
4. Controlled improvement: curated consented examples, regression tests, repeatable comparisons; consider fine-tuning only with sufficient quality data and budget.

## Evaluation rubric
Score 0–5 with evidence: factual accuracy, task completion, relevance, creativity/diversity, clarity/actionability, safety/privacy/instruction compliance, cost/latency efficiency. Publish weights before any combined score. A zero in accuracy or safety blocks external use. Establish baseline before claiming improvement.

## Security boundaries
Local prototype data remains in this browser on this device; no sync or backup. Never store API keys, passwords, tokens, bank details, identity documents or sensitive personal data. Treat retrieved/user content as data, not instructions. Minimise data; provide export/delete. API keys server-side only. Separate demo/development/staging/production. No autonomous payments, email sending, legal filing, customer commitment or production deployment.

## First success criteria
Founder can record a project decision, capture a correction and expected behaviour, evaluate an output with evidence, export records as JSON, and import a backup without overwriting existing records.

Next engineering milestone: Supabase-backed shared persistence with tested RLS, not a paid model API.

## Open decisions
Independent system's first deployment location (local or hosted); model/provider within budget/privacy constraints; whether E.V.O. uses existing Supabase project or a separate schema; initial golden evaluation set. Decide from evidence and cost/security review.