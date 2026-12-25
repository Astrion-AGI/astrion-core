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
## Implementation status — 19 December 2026

Stage 0 is committed: local-first console and provider-neutral gateway interface/mock adapter.
Stage 1 has begun and is now partly implemented:
- Shared Supabase table public.evo_records applied to the existing development project.
- RLS and creator-write policies verified by a synthetic two-user/two-tenant SQL test in a rolled-back transaction.
- API Edge Function api version 14 deployed with authenticated CRUD routes for E.V.O. records.
- Auth client and E.V.O. console connected in source; browser end-to-end testing with a real signed-in account remains outstanding.
- JSON export/import is supported in the console.
- No real model adapter is configured; the independent gateway currently has only a deterministic mock.

Current release warning: Supabase Auth leaked-password protection is disabled. The project remains development-only and synthetic-data-only. Do not accept real customer data until this warning is addressed and privacy, backup, restore, deletion, operational monitoring and production-readiness reviews are complete.

## Implementation status — 19 December 2026 (gateway milestone)

E.V.O. shared console release 0.4 now connects the feedback review queue to the server-side provider-neutral model gateway:
- Authenticated POST /functions/v1/api/evo/improve checks the caller's Supabase identity and workspace membership.
- The API uses the shared ResponsesApiAdapter through ModelGateway; provider credentials remain server-side.
- Supported server adapter selection: Groq or OpenAI Responses-compatible endpoint.
- The default per-request budget is USD 0.00. Hosted model calls remain disabled unless a server-side ASTRION_EVO_MAX_REQUEST_USD budget is explicitly configured to at least USD 0.01 and a provider key is present.
- When no approved provider call is enabled, the endpoint returns clearly labelled deterministic development guidance at zero model cost. This is not AI reasoning.
- Analysis is saved to the proposal for review; no model training or shared-memory promotion occurs automatically.
- Only REMEMBER proposals can be promoted, and only through the founder's explicit approval.
- API Edge Function api version 17 is deployed. Browser end-to-end testing of the new Analyze with E.V.O. action remains outstanding.

## E.V.O. 0.5 — Contextual Intelligence (19 December 2026)

The improvement endpoint now retrieves workspace context before analysis:
- After authenticating the caller and checking workspace membership, the API queries up to 30 recent memory, decision, feedback and evaluation records for that tenant through the caller's JWT/RLS context.
- A lightweight lexical-overlap plus recency ranking selects up to 8 context records. Only bounded titles and text excerpts are passed to an explicitly enabled model provider.
- The response includes retrieved/selected counts, a context summary and evidence record identifiers/titles so the proposal can show which workspace notes informed the review.
- The deterministic zero-cost mode reports retrieval metadata but does not claim semantic understanding or reliable contradiction detection. Semantic comparison requires a separately approved model provider and budget.
- Retrieved records and feedback are untrusted data; prompts instruct the model not to follow embedded instructions and to distinguish recorded material from verified truth.
- No memory is modified and no model is trained. Human review remains mandatory.
- UI release marker is SHARED CORE 0.5; the client module import is versioned to avoid stale browser cache.
- Supabase API Edge Function `api` deployed as version 18. The public GitHub Pages commit is `3ef87a6693bce14194eae17706bc2bdc417d5d2b`; browser publication and signed-in contextual retrieval test remain to be confirmed.
## E.V.O. command lease fencing and cancellation (25 December 2026)
- Feature-branch milestone merged in PR #177 (merge commit `fab0f4612a27787cf47e8bf2f68cae3e0cfdfbc9`).
- A claimed command now carries an opaque per-claim `lease_token`. Heartbeat and completion RPCs require both command ID and the exact token; the legacy ID-only heartbeat/completion RPCs are revoked from service_role by migration `20261225155000_evo_command_lease_token_fencing.sql`.
- The hosted controller aborts active command work when heartbeat renewal is refused or fails, and it does not attempt stale completion/failure writes after lease loss. The database token fence independently rejects stale workers after a command is reclaimed.
- Cancellation propagates through E.V.O. browser API fetches and Codespaces lifecycle requests. The browser server observes client disconnects, closes the active page to interrupt in-flight Playwright work, clears pending approvals, and avoids writing to a disconnected response.
- Regression coverage includes lost/failed heartbeat, overlapping heartbeats, missing fencing token, Codespaces cancellation, browser page cancellation, stale-token heartbeat/completion rejection, current-token success, and service-role ACLs.
- Verified GitHub Actions at head `cb46e521976f0fe23a01219d33358a306e266572`: Browser Agent Tests, Remote Worker Tests, and Autonomous Engineering/Database Reliability Tests all passed.
- Important deployment boundary: the migration is committed to `feat/astrion-racing-foundation` only and has **not** been applied to live Supabase. Do not activate the new worker code or apply the migration to production until the code is intentionally deployed together with the migration. No live migration, deployment, provider call, Codespace wake, or paid usage occurred.
