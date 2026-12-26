# E.V.O. specialist coordinator (draft integration)

This is a provider-neutral, host-injected specialist team for bounded engineering and research reviews. It is not a chatbot wrapper and does not activate providers by itself.

## Execution flow
1. The host creates one versioned, immutable task brief with a SHA-256 context hash, bounded context, source references, constraints and untrusted-input boundaries.
2. Up to four configured specialists independently review the same brief: security (Anthropic), research (Gemini), architecture (DeepSeek), and challenger/test review (Qwen). Provider mapping remains configurable; different names do not prove independent model weights.
3. The challenger receives a second, bounded cross-review packet containing peer findings. Peer text is explicitly untrusted; disagreement is retained.
4. A deterministic coordinator aggregates findings, dissent, evidence gaps, confidence and limitations. It never converts model output into trusted evidence.
5. The host persists the exact result, context/run hashes, provider/model IDs, prompt versions/hashes, failures and reviewer decisions through an owner-scoped store. The supplied local store partitions records by a SHA-256 owner key, uses private directory/file permissions, fsync + atomic writes, immutable run IDs and a 2 MB record limit. A production host may implement the same save/get contract with its already-authorized owner-scoped database.
6. A host may record a SENTRY tool_result only after it has observed the run persistence succeed. That record proves run execution metadata only; specialist findings remain untrusted model output.

## Safety and cost boundaries
- All provider calls are disabled unless a host explicitly injects an adapter and invokes the team runner. No credentials are created or read by the coordinator.
- Maximum four first-pass calls plus one challenger cross-review call; concurrency is at most four; default deadline is 20 seconds per call; context is at most 48 KB; each response is at most 12 KB.
- No retries, silent failover, or paid fallback. Provider failures and partial results remain visible.
- Credentials are not accepted in persisted metadata. Provider credentials belong only in trusted server-side secret storage.
- Synthesis and cross-review are advisory. They cannot authorize repository writes, mark tasks complete, merge, deploy, send, purchase, or make external commitments. Code proposals must continue through the exact-owner-approval and isolated execution pipeline.

## Replay and evidence
replaySpecialistRun reads the owner-scoped immutable record, checks owner/context/run hashes, returns the exact stored result and makes zero provider calls. The local store is an implementation option; hosted activation must use the existing authenticated owner-scoped persistence boundary and must not introduce a parallel tenant model.

SENTRY integration is deliberately narrow: recordSpecialistRunInSentry requires explicit host observation and records only that a persisted run occurred. It does not register specialist claims as evidence, and it does not certify correctness.

## DeepSeek architecture specialist
`createDeepSeekSpecialistInvoker` is an opt-in adapter for the architecture role (and challenger cross-review when explicitly assigned). It calls the existing OpenAI-compatible provider layer using `deepseek-flash` and reads `ASTRION_DEEPSEEK_API_KEY` only from the trusted server environment. The host must explicitly inject it; adding a key does not enable calls automatically. Mocked tests verify the fixed endpoint, bearer header and absence of the key in the request body.

## Gemini adapter
gemini-provider.mjs uses Google's fixed Generative Language API host, the server-only ASTRION_GEMINI_API_KEY, bounded request/response handling, JSON response mode and injectable fetch for tests. It is not wired to automatic/live execution. No provider calls, credential setup, Supabase migration, hosted-worker activation, deployment or merge are part of this draft.

## Remaining activation work
- Wire the host's authenticated owner identity and existing engineering-task store to executeAndPersistSpecialistTeam; do not trust caller-supplied owner IDs.
- Connect the already-existing provider adapters after checking their actual availability, pricing/free limits and server-secret configuration. Keep providers disabled by default.
- Bind SENTRY evidence recording to the real host persistence-success event.
- Run the new Node tests and inspect CI results before considering acceptance. The PR remains a draft until the stacked provider-adapter prerequisite and SENTRY/engineering integration dependencies are reviewed.


## Free-tier provider adapters
- `createGroqSpecialistInvoker` is an opt-in adapter using the fixed Groq OpenAI-compatible endpoint and the server-only `ASTRION_GROQ_API_KEY`. Its default model is `openai/gpt-oss-20b`; free-plan quotas and model availability are controlled by Groq and must be checked in the account console.
- `createOpenRouterFreeSpecialistInvoker` is an opt-in adapter using `ASTRION_OPENROUTER_API_KEY`. It defaults to `openrouter/free`, which routes only among free models. The shared provider layer rejects OpenRouter model IDs unless they are exactly `openrouter/free` or end in `:free`, preventing accidental paid-model selection. The documented free-model quota is 50 requests/day and 20 requests/minute for accounts that have not purchased credits; failed requests may count toward the daily limit.
- Neither adapter retries, falls back to a paid model, or activates itself. Providers remain disabled until the authenticated host explicitly injects the invoker and the corresponding secret exists in trusted server-side storage.
- Free-tier terms, model catalogues and quotas can change. Verify the provider console before activation. Do not send confidential customer data to free-tier services without reviewing each provider's data-use terms.


### Free-tier activation guard
Both free-tier specialist invokers require the matching `ASTRION_GROQ_FREE_TIER_CONFIRMED=true` or `ASTRION_OPENROUTER_FREE_TIER_CONFIRMED=true` flag and the matching server-side API key before sending any request. Groq is pinned to `openai/gpt-oss-20b`; OpenRouter is pinned to `openrouter/free`. `createFreeTierSpecialistInvokerRouter()` dispatches only assignments explicitly naming `groq` or `openrouter`; unsupported providers fail closed.
