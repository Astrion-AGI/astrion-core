# E.V.O. free-tier AI provider activation

The browser planner can use Groq or OpenRouter through the existing server-side provider adapters. This integration is opt-in and does not activate itself.

## OpenRouter server-only configuration

The OpenRouter key must be stored in the trusted Codespace/server environment as `ASTRION_OPENROUTER_API_KEY`. Select it only after explicitly accepting the provider's free-tier terms and limits:

- `ASTRION_EVO_FREE_PROVIDER=openrouter`
- `ASTRION_OPENROUTER_API_KEY` (secret)
- `ASTRION_OPENROUTER_FREE_TIER_CONFIRMED=true`

The model is pinned to `openrouter/free`. The adapter rejects paid model IDs. There is no automatic paid fallback, retry, or provider switching. A quota, authentication, or network error is returned after one request.

## Groq alternative

For Groq, configure `ASTRION_EVO_FREE_PROVIDER=groq`, `ASTRION_GROQ_API_KEY`, and `ASTRION_GROQ_FREE_TIER_CONFIRMED=true`. The model is pinned to `openai/gpt-oss-20b`. Do not configure either provider as an automatic fallback for the other.

Missing credentials or the explicit free-tier confirmation causes a fail-closed response before any provider request. Provider free tiers and quotas are controlled by the providers and can change; the confirmation flag is an owner acknowledgement, not a guarantee that billing can never occur. Do not enter payment details or enable a paid plan.

Never put API keys in browser code, repository files, logs, task payloads, or chat. Store them only in the trusted server's secret environment. Authenticated diagnostics report only the selected provider and boolean readiness; they never return key values.

This connects free-tier providers to E.V.O.'s existing browser-task planner. It does not complete the specialist coordinator's authenticated hosted-task-store/SENTRY integration. No provider is activated by this change, and CI uses dummy credentials with mocked provider calls only.

## Four-provider coordinator auditor (CLōD)

The hosted four-provider coordinator uses CLōD as its third-stage independent auditor. The model is pinned to `clod/gemma-4-31b-it`, which is marked Free in the CLōD model catalog. CLōD documents a no-card daily allowance of 50 free text requests and 200,000 tokens per team; each free request is limited to 8,000 input tokens and 2,000 output tokens. E.V.O. further caps this coordinator at 10 CLōD calls per UTC day and 1,200 output tokens, and rejects oversized prompts locally.

Configure `ASTRION_CLOD_API_KEY` and `ASTRION_CLOD_FREE_TIER_CONFIRMED=true` in the trusted server environment. Prefer a CLōD sandbox key with a $0 budget: CLōD documents that it blocks billed models while still allowing eligible free models. The adapter pins the free model and has no paid fallback, retries, or automatic provider switching. If CLōD requires a one-time human check or its free allowance is unavailable, stop and report the provider error; do not add a payment method or top up.

SambaNova was removed from the active coordinator path after its live API returned HTTP 402 stating that a payment method is required. It is not treated as a usable no-card free provider for ASTRION.

CLōD states that commercial use follows each underlying model provider's terms. Before using outputs in a commercial product, verify the specific Gemma model license and CLōD terms; the free allowance alone is not a commercial-use license.
