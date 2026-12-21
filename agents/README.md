# ASTRION — AI Agents Department

## Purpose
Build a supervised multi-agent system that can coordinate research, product, engineering, operations and customer work. The registry documents specialist roles; it does not imply every role is already an autonomous agent.

## Specialist roles
- ORCHESTRATOR — strategy and task routing.
- ATLAS — market and human-needs research.
- NOVA — product requirements and customer experience.
- FORGE — software engineering.
- SENTINEL — security and safety review.
- PULSE — ethical growth and customer success.
- LEDGER — pricing, finance and unit economics.
- Additional specialist roles remain proposed until their permissions, tests and tools are implemented.

## Current technical foundation
- Deterministic task validation and role/action permissions.
- Duplicate task ID protection and metadata-only audit events.
- A dry-run-only runtime; no LLM or external side effects.
- Short-lived HMAC approval-proof verification bound to founder identity and exact task contract, with a mandatory atomic nonce-consumption callback.
- Proposed tenant-scoped Supabase task queue with atomic leases, retry limits and worker-owned completion.
- Server-side one-shot worker scaffold at `agents/worker/run-once.mjs`.
- Read-only GitHub, HubSpot and Apollo connector scaffolds.

## Safety and deployment status
The approval module verifies proofs but does not authenticate users or issue approvals. Production use also requires a durable nonce-consumption store, an authenticated issuer and a persistent audit record. The queue migration is source code only and has not been applied to Supabase. The worker is not deployed and has no production credentials. HubSpot and Apollo require their own official credentials; ChatGPT's connected-app credentials are not reused. No customer messages, CRM writes, spending or production deployments are enabled.

## Operating principles
- Specialized responsibilities and least-privilege permissions.
- Human approval for external communication, financial/legal commitments, sensitive data and production release.
- Evidence-backed research; clearly label hypotheses.
- Test changes before release.
- Protect customer data and secrets.
- Prefer no-cost infrastructure until ASTRION earns revenue.
