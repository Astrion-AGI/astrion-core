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
