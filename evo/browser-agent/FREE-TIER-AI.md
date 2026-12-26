# E.V.O. free-tier AI provider activation

The browser planner can use Groq or OpenRouter through the existing server-side provider adapters. This integration is opt-in and does not activate itself.

## Server-only configuration

For Groq, configure these variables in the trusted E.V.O. server environment:

- `ASTRION_EVO_FREE_PROVIDER=groq`
- `ASTRION_GROQ_API_KEY` (secret)
- `ASTRION_GROQ_FREE_TIER_CONFIRMED=true`

The model is pinned to `openai/gpt-oss-20b`.

For OpenRouter, configure:

- `ASTRION_EVO_FREE_PROVIDER=openrouter`
- `ASTRION_OPENROUTER_API_KEY` (secret)
- `ASTRION_OPENROUTER_FREE_TIER_CONFIRMED=true`

The model is pinned to `openrouter/free`; the provider layer also rejects non-free model IDs.

Do not configure both providers as an automatic fallback. Select one provider explicitly. A quota, authentication, or network error is returned after one request; E.V.O. does not retry or switch providers. Missing credentials or the explicit free-tier confirmation causes a fail-closed response before any provider request.

Never put API keys in browser code, repository files, logs, task payloads, or chat. Store them only in the trusted server's secret environment. Provider free tiers and quotas are controlled by the providers and can change; the confirmation flag is an owner-controlled acknowledgement, not proof that the provider will never bill. Do not enter payment details or enable a paid plan.

## Scope and remaining work

The authenticated `/diagnostics` response reports the selected free-tier provider and a boolean readiness state without exposing the API key. The browser-task planner reads the provider selection and key from the server process environment. This connects the free-tier providers to E.V.O.'s existing browser-task planner. It does not yet connect the specialist coordinator to the authenticated hosted engineering-task store or SENTRY persistence path. Specialist-team activation remains a separate integration task. No provider key is configured by this change, no live API call is made, and no provider is activated by default.
