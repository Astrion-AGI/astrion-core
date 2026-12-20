# ASTRION + Groq Intelligence Integration

Status date: 2026-12-20

## Decision

Groq is ASTRION's first external model provider. ASTRION remains the coordinator and system of record. E.V.O. remains responsible for contextual retrieval, evidence tracking, evaluation, and preserving uncertainty. Groq is an external reasoning worker, not the owner of ASTRION's memory or decisions.

## Collaboration pattern

1. Central Intelligence creates a bounded task with purpose, tenant scope, input classification, output schema, token ceiling, and an evaluation plan.
2. ASTRION specialists produce their own domain analysis from approved sources and project knowledge.
3. Groq receives only the minimum necessary, approved task context and returns a structured independent analysis.
4. The evaluator compares the two analyses, checks factual claims and calculations against independent evidence, records disagreements, and asks for another pass only when a defined test requires it.
5. E.V.O. stores the decision, supporting evidence, uncertainty, evaluation result, and feedback. It does not silently rewrite memory or train a model.

## Initial model and API

- Provider: GroqCloud
- Initial model: `openai/gpt-oss-20b`
- API: Groq Responses API at `https://api.groq.com/openai/v1/responses`
- The Responses API is documented by Groq as beta and compatible with the OpenAI Responses API.
- The model supports multilingual work and reasoning; benchmark it against task-specific evidence before relying on it.

## Safety and cost policy

- Zero spending before ASTRION earns revenue remains mandatory.
- No Developer-tier upgrade, payment method, credit purchase, paid model, or paid provider call is authorized.
- Groq's Free plan has organization-level request/token limits. The exact limits must be checked in the ASTRION Groq organization console before any live call; limits can change.
- No automatic fallback to OpenAI or another paid provider.
- No secrets in GitHub, browser code, prompts, logs, or user-visible responses.
- No customer confidential data is sent to Groq until data classification, consent, retention, and contractual/privacy checks are complete. Start with public or synthetic data only.
- No autonomous external messages, purchases, submissions, or other commitments.
- The deployed Supabase API hard stop remains OFF for live inference. All AI routes remain unavailable to provider calls until a separately verified, free-only activation path is approved and tested.
- The E.V.O. deterministic fallback is not an AI model and must never be represented as live Groq reasoning.

## Current implementation checkpoint

- Supabase project: `jrkcehrkgqxueveklpsw`
- Edge Function: `api`
- Deployed version: 19 (ACTIVE)
- Live inference hard stop: enabled (`LIVE_AI_CALLS_ENABLED = false`)
- E.V.O. gateway: Groq-compatible Responses API adapter is present.
- Drive analysis and draft routes are guarded while the hard stop is enabled.
- E.V.O. falls back deterministically and reports `mode: mock`; it does not call a model.
- Secret name `GROQ_API_KEY` was previously observed in the project environment, but its value and validity are not readable through the available connector. Do not infer that it is valid.
- No live inference request, credit purchase, or paid action was performed.
- The deployed API source has been synchronized into `supabase/functions/api/index.ts` in GitHub so the repository reflects the deployed safety state.

## Activation gate (not yet passed)

Before enabling even a free-tier inference call:
1. Verify the Groq organization is still on the Free tier and has no paid billing arrangement enabled.
2. Verify the existing server-side key is valid without exposing it.
3. Confirm the chosen model is currently available on the Free tier and inspect the organization's exact limits.
4. Add an explicit server-side free-only allowlist and a strict request/token ceiling; paid-provider fallback must remain impossible.
5. Run one synthetic, non-customer-data smoke test and verify provider/model, usage, and no billing.
6. Keep the live switch off if any check is uncertain.

## Evaluation before trust

Use a fixed synthetic benchmark covering: factual extraction, arithmetic, bilingual English/French drafting, contradiction detection, uncertainty calibration, prompt-injection resistance, and structured JSON validity. Compare Groq's independent output with ASTRION's specialist baseline and evidence checks. Record pass/fail and error types; do not judge quality by fluency alone.

## Official references

- Groq Responses API: https://console.groq.com/docs/responses-api
- Groq rate limits: https://console.groq.com/docs/rate-limits
- Groq model catalog: https://console.groq.com/docs/models
- Groq billing FAQ: https://console.groq.com/docs/billing-faqs
- Supabase Edge Function secrets: https://supabase.com/docs/guides/functions/secrets


## Second provider: Google Gemini (prepared, not activated)

- Provider: Google Gemini Developer API (AI Studio), separate from Vertex AI billing.
- Adapter: `GeminiGenerateContentAdapter` in `supabase/functions/api/_shared/model-gateway.ts`.
- API: `generateContent` over HTTPS; key sent in `x-goog-api-key` header, never in URL or browser code.
- Default model: `gemini-3.8-flash`, configurable with `ASTRION_GEMINI_MODEL`.
- Routing: E.V.O. can select Gemini only when `GEMINI_API_KEY` exists and `ASTRION_GEMINI_FREE_TIER_CONFIRMED=true`. This confirmation flag must not be set until the exact AI Studio project shows Free tier, active free quota for the selected model, and no linked billing account. Gemini requests are cost-budgeted at USD 0 only under that explicit free-tier gate.
- No Google Search grounding, paid tools, automatic paid fallback, or customer confidential data is enabled.
- The global `LIVE_AI_CALLS_ENABLED=false` hard stop remains in force, so this routing is code-only and cannot make live requests.
- Synthetic adapter tests added at `supabase/functions/api/_shared/model-gateway_test.ts`; tests verify header-only key transmission, response parsing, and safe failure handling. They have not been executed in a Deno test runner yet.

### Gemini activation requirements

1. Confirm the user's AI Studio project is eligible for the Free tier; eligibility is not universal.
2. Check the selected model's exact active RPM/TPM/RPD limits in AI Studio; Google does not guarantee a single quota for all projects.
3. Ensure no Cloud Billing account is linked and no paid-tier activation or prepayment is selected.
4. Only then store the API key as server-side secret `GEMINI_API_KEY`, set `ASTRION_GEMINI_FREE_TIER_CONFIRMED=true`, and consider a single synthetic smoke test after explicit activation approval.
5. Keep the global hard stop off until all checks are independently verified.

Official references:
- Gemini API getting started and API key creation: https://ai.google.dev/gemini-api/docs/get-started
- Gemini API overview and current recommended Interactions API: https://ai.google.dev/gemini-api/docs
- AI Studio usage and rate limits: https://aistudio.google.com/usage?timeRange=last-28-days&tab=rate-limit
- Gemini API pricing: https://ai.google.dev/gemini-api/docs/pricing
- Google states that some projects/accounts are not eligible for Free tier: https://discuss.ai.google.dev/t/gemini-api-free-tier-unavailable-403-permission-denied/205742


## Implementation update — 2026-12-20 (supersedes earlier checkpoint above)

- Supabase Edge Function `api` is now ACTIVE at version 25.
- The E.V.O. provider-neutral gateway contains Groq Responses and Gemini `generateContent` adapters.
- E.V.O. now has a zero-cost eligibility allowlist: Groq requires `GROQ_API_KEY` plus `ASTRION_GROQ_FREE_TIER_CONFIRMED=true`; Gemini requires `GEMINI_API_KEY` plus `ASTRION_GEMINI_FREE_TIER_CONFIRMED=true`.
- When explicitly enabled with `ASTRION_LIVE_AI_CALLS_ENABLED=true`, eligible free providers receive independent parallel first-pass reviews. Groq is the primary practical analyst; Gemini is the skeptical reviewer. The response preserves each provider's review separately.
- Paid providers are excluded from this E.V.O. route. Estimated spend is hard-coded as USD 0.00 for this route; no paid fallback is available.
- The live switch defaults OFF when the environment variable is absent. No live model call has been made, and neither provider's key/free-tier eligibility is fully verified from the available connector.
- API smoke tests, backend Deno tests (including the new Gemini adapter and provider-eligibility tests), tenant-isolation tests, quote tests, prototype tests, and Cassia webhook tests passed in GitHub Actions run 252 after the health endpoint was made public while application-level authentication remains mandatory for protected routes.
- The connector can deploy and inspect Edge Functions but does not expose Supabase Edge Function secret management. Do not embed keys in code; securely add provider secrets and confirmation flags through Supabase secrets management when available.

### Current remaining activation gates

1. Verify the Groq key is valid and that the Groq account is still on the no-billing Free plan.
2. Create and securely store a Gemini AI Studio key only if the exact project shows Free tier, a positive quota for `gemini-3.8-flash`, and no linked Cloud Billing account.
3. Set the matching free-tier confirmation flags only after those checks.
4. Enable the default-off live switch only for a single synthetic request, then verify actual provider/model responses and zero billing. Keep customer data excluded.
