# E.V.O. Multi-Model Collaboration — Design

Status: architecture proposal committed for staged implementation; no external model providers are connected by this document.
Last updated: 2026-12-20

## Objective

Allow E.V.O. to request independent analysis from multiple model providers, compare disagreements, and produce an evidence-checked synthesis. This is model collaboration through APIs, not direct partnership, endorsement, or private agent-to-agent communication with AI companies.

## Provider capability reality

- OpenAI: existing provider-neutral gateway has an OpenAI Responses-compatible adapter path. Actual calls remain disabled unless a server-side key and explicit non-zero budget are configured.
- Groq: existing gateway notes a compatible adapter path; verify current endpoint/model support before enabling.
- xAI / Grok: official API exposes Responses and chat-completions endpoints and documents OpenAI-compatible usage. Implement a dedicated xAI adapter or a carefully tested compatible adapter. API access requires an xAI account and key; usage is subject to provider billing/credits.
- Anthropic / Claude: official API exposes the Messages API and Managed Agents. The Messages API has a different request/response shape from OpenAI Responses, so implement a separate adapter and normalize its output into E.V.O.'s internal schema.
- Google / Gemini and other providers: add only through separately tested adapters, not by assuming all APIs are interchangeable.

Official documentation:
- Anthropic API overview: https://platform.claude.com/docs/en/api/overview
- Anthropic Messages API: https://platform.claude.com/docs/en/build-with-claude/working-with-messages
- xAI API: https://grok.com/product/api
- xAI quickstart: https://docs.grok.com/developers/quickstart
- Google Model Garden: https://docs.cloud.google.com/gemini/platform/models

## Collaboration protocol

### 1. Task router
For each task, E.V.O. records:
- task ID, objective, domain and risk level
- permitted data scope and redaction status
- required output schema and evaluation criteria
- approved providers/models (allowlist)
- maximum cost, token and time budgets
- whether independent model calls are permitted

Default mode: no external model calls and USD 0.00 spend.

### 2. Independent first-pass analysis
When explicitly enabled and affordable, send the same bounded task to two or more providers independently. Do not reveal one model's answer to another during the first pass. This reduces anchoring and makes disagreement observable.

### 3. Structured outputs
Each model returns:
- proposed answer or solution
- evidence and source references
- assumptions and uncertainty
- counterarguments and failure modes
- tests or observations that would falsify its answer
- confidence rationale (not a numerical confidence score unless calibrated)

### 4. Cross-examination
A reviewer model receives anonymized candidate outputs and is asked to:
- identify unsupported claims
- find contradictions and missing cases
- propose discriminating tests
- distinguish factual disagreements from value or scope disagreements

Models are critics, not ground truth. A model must not be allowed to validate its own unsupported claim.

### 5. Independent evaluator and synthesis
Prefer deterministic tests, source verification, calculations, external ground truth, and human expert review. The synthesizer must preserve unresolved disagreement and cite evidence. It must not decide by majority vote alone.

### 6. Outcome feedback
Store task-level metadata and evaluation results. Store full prompts/responses only when permitted, necessary, and covered by the data-handling policy. Do not reuse confidential customer data across tenants or train on it without separate explicit permission.

## Risk tiers and permissions

- Tier 0: public information and synthetic examples. May use approved free/local resources within limits.
- Tier 1: non-sensitive internal project material. Use only approved providers and documented retention settings.
- Tier 2: confidential/customer data. Default deny; require customer permission, minimization, redaction, security review and provider data-processing review.
- Tier 3: credentials, payment data, identity documents, special-category or highly sensitive information. Never send to third-party models through this collaboration workflow.

External communications, financial actions, production deployments and customer commitments always require human approval.

## Evaluation policy

Compare each provider and the collaboration ensemble against a single-model and no-model baseline:
- factual accuracy and citation support
- task completion / test pass rate
- unsupported claim rate
- contradiction detection
- human correction and escalation rate
- latency and reliability
- cost per accepted task
- privacy and safety violations

A multi-model result is not automatically better. Keep it only when measured gains justify added complexity, latency, data exposure and cost.

## Budget and activation gates

- ASTRION policy: zero spending before revenue; do not request API top-ups or paid credits.
- Every provider has a hard server-side spend ceiling, default USD 0.00.
- No provider call unless an explicit budget is enabled and the call is within that budget.
- Prefer local/open-weight models only where compute, licensing, privacy and quality make them genuinely free and feasible.
- Do not place provider keys in browser code, GitHub, prompts, or chat. Use server-side secrets management only.
- Never ask the founder to paste API keys into this conversation.

## Implementation sequence

1. Define a provider-neutral internal interface and normalized response schema.
2. Add mock provider fixtures for OpenAI-compatible, Anthropic Messages, and xAI-compatible response shapes; test normalization without network calls.
3. Add provider adapters behind disabled feature flags and USD 0.00 default budgets.
4. Add an orchestrator for independent first-pass, critique, evaluator and synthesis stages with strict step limits.
5. Add synthetic benchmark tasks and compare single-model, multi-model and deterministic baselines.
6. Only after revenue and explicit approval, enable a provider with a small hard budget and privacy review.
7. Expand only when measured improvement exceeds cost and risk.

## Non-goals

- No claim of partnership or endorsement by OpenAI, Anthropic, xAI, Google or any other company.
- No access to their private internal agents or model weights.
- No unbounded agent loops or automatic self-modification.
- No provider majority vote as a substitute for evidence.
- No hidden paid API usage.
- No use of customer data for model training without separate permission.

## Decision

ASTRION should become provider-neutral and model-collaborative, while remaining evidence-led, privacy-preserving, human-governed and cost-controlled. The first deliverable is a tested mock orchestration protocol; real provider access comes later, only when approved and affordable.


## Implementation status update — 2026-12-20

The first provider-collaboration slice is now implemented in the ASTRION Supabase API:

- Groq Responses and Gemini `generateContent` adapters are available through the provider-neutral gateway.
- E.V.O. selects only providers with both a configured server-side key and an explicit free-tier confirmation flag.
- When the default-off live switch is explicitly enabled, the eligible free providers run independent first-pass reviews concurrently on the same bounded synthetic/internal task context. The Groq role emphasizes practical analysis; the Gemini role emphasizes skeptical review. Their outputs remain separately visible in `agent_reviews`; no majority-vote synthesis is performed.
- The E.V.O. route excludes paid provider fallback and reports USD 0.00 estimated spend. The live switch remains off by default.
- Supabase Edge Function `api` version 25 is ACTIVE. GitHub Actions quality run 252 completed successfully, including Deno type-checking, Gemini adapter/policy tests, API health/auth smoke tests, tenant isolation, and existing product/prototype/webhook tests.
- No live provider inference has yet been made. The connector cannot manage Supabase Edge Function secrets, so credential verification and free-tier flags remain outstanding.

This is an initial independent-review ensemble, not yet the complete protocol above. Cross-examination of each other's outputs, evidence-based evaluation, and final synthesis remain future stages after live free-tier inference is verified.
