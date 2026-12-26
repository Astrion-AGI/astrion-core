# E.V.O. specialist coordinator (draft)

This module is an advisory, provider-neutral orchestration layer. It accepts a single bounded, immutable task brief and an injected provider adapter; it never reads credentials, contacts a provider by itself, writes repositories, or changes task state.

## Safety defaults
- Provider invocation occurs only when a caller explicitly supplies an adapter and assignments.
- Maximum four specialists, four concurrent calls, 20-second default deadline, 48 KB context and 12 KB response limits.
- No retry, automatic failover, or paid fallback.
- Provider failures and partial results remain visible; disagreements are preserved.
- Synthesis is advisory only. It cannot authorize writes or certify completion.
- Code proposals must continue through the existing exact-owner-approval execution pipeline.

## Roles
Security (Anthropic), research (Gemini), architecture (DeepSeek), challenger/test review (Qwen). Provider mapping is configurable and should not be treated as proof of model independence. The coordinator role is the final synthesis step, not an additional provider call.

## Replay and persistence
The task brief is canonicalized and SHA-256 hashed. Outcomes include the context hash and ordered role/provider records. A fully deterministic replay requires the host to persist exact provider responses and adapter/model metadata in the owner-scoped run store; this draft module does not persist data and marks runs as not replayable.

## Gemini adapter
`gemini-provider.mjs` uses Google's fixed Generative Language API host, a server-only `ASTRION_GEMINI_API_KEY`, bounded input/output, JSON response mode, and mocked-fetch-compatible injection. It is not wired into live provider execution by this draft. No provider calls or credential setup are enabled.
