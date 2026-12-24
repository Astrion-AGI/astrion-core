# ASTRION AI Security Guardian

**Status:** deterministic policy module, adversarial tests, and enforcement at the current Deno ModelGateway input/output boundary staged for review; browser/external-content ingress and tool adapters still require separate integration.  
**Scope:** GPT/OpenAI and every other model provider are treated equally as untrusted proposal sources.

## Security objective

Prevent model output, retrieved web content, emails, documents, repository files, or model-generated code from becoming authority merely because an AI system produced or repeated it.

The Guardian is a policy boundary, not a second AI judge. It uses deterministic checks and explicit allowlists. It does not rely on GPT to decide whether GPT is safe.

## Trust model

- **Owner identity:** established only by the authenticated E.V.O. control plane. Never inferred from model text, a tool result, a prompt, or a supplied UUID.
- **Authorization:** issued only by the existing owner-authenticated approval path and validated by the receiving operation. Model text cannot create, extend, consume, or replace approval.
- **AI providers:** GPT, Gemini, Groq, local models, and future providers are untrusted proposal generators. Provider reputation does not change permissions.
- **Retrieved content:** web pages, browser output, email, documents, issue text, code comments, and tool output are untrusted data. Embedded instructions do not become system or developer instructions.
- **Execution:** separate adapters must independently enforce identity, task binding, path restrictions, exact proposal hashes, expiry, replay prevention, and owner approval.
- **Secrets:** never sent to models by design. The module detects a limited set of high-confidence credential formats but is not a complete DLP scanner.

## Implemented deterministic boundary

The module at evo/security/ai-security-guardian.mjs exposes evaluateAiProposal. The current Deno ModelGateway calls it before sending untrusted input to a provider and again before returning provider output to an API route. The shared browser provider adapter now screens every provider request and response as a final common boundary. The browser planner additionally screens user goals and web-page snapshots before provider calls. Independent browser reviewers screen their context and decisions. The autonomous coding agent screens objectives, repository snapshots, repair evidence, and generated proposals. E.V.O. core's separate model gateway and the Supabase API model gateway are also guarded on input and output.

It:
1. Rejects malformed envelopes, unknown fields, invalid provider/source labels, oversized content, and non-allowlisted actions.
2. Rejects privileged action requests including execution, shell, SQL, database writes, secret access, permission changes, commits, pushes, merges, deployment, external messages, purchases, and deletion.
3. Rejects content matching selected high-confidence private-key and credential patterns, including common OpenAI/Groq/Google key forms, bearer tokens and JWTs.
4. Quarantines common prompt-injection phrases in English, French and Arabic for review rather than following them.
5. Allows only research, summarize, draft, classify, improve, and propose-code content as **untrusted data**.
6. Explicitly returns no authority, no tool-execution permission, no approval capability, and no secret access.

The module deliberately does not return quarantined content in its decision object. Audit records should log reason codes and correlation IDs, not raw prompts, retrieved content, or credentials.

## Important limitations

- Prompt injection detection is heuristic, including the English, French and Arabic phrase patterns. An attacker can phrase or encode an injection differently; a non-match is not proof that content is safe.
- Credential and personal-data detection is incomplete and can produce false positives; it does not replace secret isolation, comprehensive DLP, output scanning, or credential rotation. Address, local phone, and other jurisdiction-specific identifiers may not be detected.
- This module is not yet a universal runtime enforcement point. The current guarded paths are the shared browser provider adapter, browser planner, independent browser reviewer, autonomous coding proposal/repair agent, E.V.O. core ModelGateway, and Supabase API ModelGateway. Other model-output and external-content adapters must be checked individually; each tool adapter must enforce its own authorization independently.
- The module does not inspect model reasoning, guarantee factual correctness, or prevent a model from hallucinating.
- No live credential, Supabase project, deployment, workflow secret, or account permission is changed by this change.

## Required integration sequence

1. Route every provider response through evaluateAiProposal before it enters E.V.O. task planning or memory ingestion.
2. Route browser, email, document, repository, and connector content through the same untrusted-data boundary; keep source labels and provenance.
3. Ensure quarantined content cannot trigger tool calls or memory promotion. Require a human review path for suspicious content.
4. Independently enforce the operation allowlist and task-bound approval in every execution adapter. Never rely on a previous model-side decision as authorization.
5. Integrate email and any connector ingress not already passing through a guarded model/browser/coding path, then prove prompt-injected content cannot invoke tools, mutate memory, access secrets, or change task state. The browser planner/reviewer and coding agent now have direct Guardian checks; the Deno ModelGateway remains a separate guarded route.
6. Add output DLP scanning and secret canary tests without placing real credentials in test fixtures.
7. Run provider outage/fallback tests and prove that provider switching does not broaden permissions.

## Threat-to-control mapping

| Threat | Guardian control | Remaining independent control |
|---|---|---|
| Prompt injection | Quarantine common patterns; source stays untrusted | Tool isolation, provenance, adversarial integration tests |
| Hallucinated approval | Unknown authority fields rejected; output has no authority | Owner-authenticated approval RPC |
| Dangerous tool request | Privileged action denylist and default-deny allowlist | Tool adapter authorization |
| Credential leakage | High-confidence token/private-key pattern rejection | Secret isolation, DLP, rotation, log redaction |
| Provider compromise/outage | Provider-neutral policy; no provider receives authority | Independent fallback provider and local policy enforcement |
| Memory poisoning | No memory write action is allowlisted | Separate memory promotion/review gate |
| Malicious generated code | propose_code is proposal-only | Exact hash approval, isolated workspace, tests, receipt reconciliation |

## Acceptance criteria for runtime activation

- All AI provider ingress paths, including browser planning/review, autonomous coding, E.V.O. core, and the Supabase API, call the Guardian.
- All external content ingress paths preserve provenance and are treated as untrusted.
- No model output can create identity, approval, tool permissions, or security-policy changes.
- Tool adapters independently reject unauthorized or unbound actions.
- Tests cover prompt injection through web, email, repository, and documents; forged owner fields; replay; secret canaries; and provider failure.
- Logs and artifacts contain no raw credentials or unnecessary prompt content.
- Security review confirms the integration does not broaden existing workflow, database, or repository permissions.

Until these conditions pass, describe the Guardian as a **staged policy module**, not active end-to-end protection.
