# ASTRION Independence Implementation Plan

**Status:** safe preparation only; no independent provider has been provisioned or tested.  
**Owner:** ASTRION founder. **Guardian:** coordinate, preserve evidence and verify recovery.  
**Budget:** USD 0–20/month maximum; no new spend without explicit approval.

## Objective

ASTRION must remain recoverable if any one provider, account, connector, model, cloud, database, Git host, domain registrar, device or automation platform becomes unavailable, restrictive, compromised or unaffordable.

The objective is not to replace GitHub with another single point of failure. It is provider-diverse, portable architecture with independently controlled copies and tested exit paths.

## What counts as independent

A fallback counts only when it:
- is controlled through a different provider and separately recoverable account;
- does not require the failed provider's identity, credentials, API, DNS, storage or billing;
- contains enough complete data and instructions to recover;
- has passed a restore or execution test with hashes and measured recovery time;
- complies with the approved budget and provider terms.

A second GitHub repository, a ChatGPT memory summary, or an untested cloud account is not an independent fallback.

## Target architecture

### Portable core

Keep source, full Git history, architecture, decisions, agent charters, task/evaluation schemas, SQL migrations, API contracts, tests, lockfiles, build instructions and provenance in documented, exportable formats: Markdown, JSON, CSV, SQL and Git bundles. Provider-specific adapters stay at the edges.

### Independent preservation

Target three copies of critical assets:
1. Primary working repository/service.
2. Secondary copy under a separately controlled provider and account.
3. Encrypted offline or immutable archive with separate deletion authority.

A mirror under the same provider account is not independent. Offline/immutable means protected against ordinary account compromise and accidental overwrite.

### Independent execution

E.V.O. task logic must be portable and separated from GitHub Actions-specific orchestration. It needs documented input/output contracts, idempotency keys, duplicate-execution protection, bounded runtime/retries/cost, least-privilege credentials, replaceable scheduler adapters, durable task state and audit logs. If no permitted/affordable model is available, deterministic and human-reviewed operation must remain possible.

### Independent AI and knowledge

ChatGPT is a collaborator, not the system of record. Preserve canonical project memory, decisions, prompts, task schemas, evaluation cases, safety rules and provenance outside ChatGPT. A replacement model must pass quality, safety, privacy and budget evaluations; it is not automatically equivalent. If all models are unavailable, core preservation and recovery operations must still function without AI.

### Independent data

Version schema, migrations, policies, functions, triggers, extensions, synthetic fixtures and approved data exports. Test restoration in an isolated database outside the primary provider. Never export secrets or real customer/personal data without privacy review and explicit approval.

### Independent identity and control

Keep founder-controlled recovery routes outside primary services: separate recovery channels, MFA/passkeys, offline recovery material, ownership evidence, and a credential inventory containing names and owners only. Never put recovery codes, private keys, tokens, passwords or identity documents in Git or agent prompts.

## Provider threat coverage

| Dependency | Threats | Required exit |
|---|---|---|
| GitHub | Outage, suspension, takeover, policy/pricing change | Independent full Git mirror, encrypted offline bundle, alternate restore test |
| ChatGPT/OpenAI | Access/memory loss, restrictions, connector removal | Portable context, model-neutral task interface, deterministic/manual fallback |
| Supabase | Outage, pause, termination, limits, credential loss | Versioned schema/policies/functions, approved export, alternate PostgreSQL restore |
| Groq/Gemini/other models | Outage, quota, rate limits, pricing, model retirement | Replaceable adapters, evaluation suite, deterministic/manual fallback |
| GitHub Actions/other scheduler | Outage, quota, workflow disabled, CI compromise | Portable worker, separate scheduler/runner, idempotent failover test |
| Domain/DNS/email | Expiry, hijack, provider closure, account lockout | DNS export, registrar recovery, alternate-domain/communication procedure |
| Connectors/APIs | Permission revoked, schema change, tool removed | Documented authorised API/export route or manual runbook |
| Device/network/power | Phone/laptop loss, OS or connectivity failure | Independent recovery route and encrypted recovery kit |
| Payment provider | Account freeze, payout block, country restriction | Lawful alternative rails and documented cash-flow continuity |

## Implementation sequence and acceptance criteria

### Stage A — Read-only inventory
Inventory repositories, branches, tags, workflows, dependencies, secrets by name only, database migrations/schemas/policies/functions/triggers/extensions, domains, DNS, email, models, connectors, payment rails and recovery paths. Classify each as verified, unknown, single-provider, at-risk or not applicable.
**Exit:** each critical asset has an owner, classification, primary location, dependencies and recovery gap.

### Stage B — Portable preservation package
Generate a full Git bundle with all refs/tags, canonical documentation, schema/migrations, tests, lockfiles and build instructions. Create SHA-256 manifest and file counts/sizes. Encrypt before remote storage.
**Exit:** integrity verified and package is readable without the primary provider.

### Stage C — Independent repository and archive
Choose a secondary host only after verifying account control, export/import, MFA, retention, terms and free-tier limits. Mirror under a separately controlled account and preserve an encrypted offline/immutable copy.
**Exit:** restore a fresh clone; compare refs, commit history, tags and hashes; run tests.

### Stage D — Independent data recovery
Start with schema-only export. Provision an alternate database only after explicit approval and cost/security review. Restore synthetic fixtures and validate RLS, grants, functions and integration tests.
**Exit:** isolated environment passes without access to primary Supabase.

### Stage E — Independent E.V.O. execution
Separate task logic from Actions orchestration; define portable worker, durable-state and scheduler interfaces. Provision an alternate runner only after account access, cost, secrets, logging and shutdown controls are verified.
**Exit:** harmless idempotent health-check completes through alternate runner while primary scheduler is disabled in a test environment.

### Stage F — AI-provider exit
Export canonical context and evaluation corpus. Compare bounded tasks across a permitted alternate model, if an account and budget are explicitly available. Test deterministic/manual fallback with all model APIs disabled.
**Exit:** core preservation, inventory, tests and recovery operate without ChatGPT or live model APIs.

### Stage G — Recovery exercises
Simulate GitHub, ChatGPT, Supabase, primary account, archive and model-provider failures. Record date, operator, source, target, hashes, RPO/RTO, results and remediation. Repeat annually and after material architecture changes.

## Current verified blockers

- GitHub is the primary source host; current connected GitHub tools do not create accounts or push to a non-GitHub host.
- ChatGPT is the current collaboration surface; E.V.O. has not been proven to operate independently of this conversation.
- Supabase is the current development data/control service; alternate database restore is unproven.
- E.V.O.'s scheduled worker uses GitHub Actions; no alternate scheduler has been deployed and tested.
- No authenticated independent Git host, offline archive destination, alternate database or alternate worker account is confirmed in available connected tools.
- Supabase organization `Astrion-AGI` is Free plan. Current docs say Free projects should use regular CLI `db dump` exports and off-site backups; automatic daily backup is not assumed.
- Connected Supabase tools provide read-only SQL/metadata and migration operations but no database dump/download. No verified DB connection string is available to this execution environment.
- Live metadata query found 0 Storage buckets and 0 Storage object metadata rows at the latest check; recheck if Storage is adopted.
- Read-only comparison found 16 live migration records but 17 repository migration files: eight version-prefix mismatches and one extra local file, `202612210001_evo_created_by_index.sql`, not recorded as applied. Its `evo_records(created_by)` index is also absent in the live catalog. No repair or application was attempted. Future CLI migration push/repair is gated until the mapping is reconciled and tested against a backup.
- Supabase CLI `db dump` excludes managed `auth`, `storage` and extension schemas, so it does not back up Auth users, password hashes, MFA factors, refresh tokens or Storage objects. Custom application data may still be sensitive and needs encryption, access control, retention and privacy review. Auth and Storage recovery require separate supported procedures.
- Therefore, independent mirroring, durable off-provider backups and external execution cannot honestly be claimed as complete. Safe preparation can continue without them.

## Safety rules

No spending, subscription, top-up, external registration/message, account creation, deployment, secret retrieval/printing, credential rotation, ownership change, destructive action, production data export or production migration without required explicit approval. Keep working services intact until replacements pass isolated tests. Never bypass provider policies; use lawful alternatives or manual fallback.

## Decision log

- 2026-12-24: Founder clarified independence must cover GitHub, ChatGPT/OpenAI, Supabase, model providers and all other single-provider dependencies.
- 2026-12-24: Adopt provider-diverse preservation, portable execution, independent identity/recovery and tested exit paths.
- 2026-12-24: Prioritise preservation and restore evidence before migrating working compute solely because of an assumed Actions allowance limit.
- 2026-12-24: Supabase Free-plan backup gap verified against current Supabase docs; no automatic daily backup assumed for ASTRION's project.

## Execution progress — 2026-12-24

- Guardian source-preservation workflow generated a verified full-history Git bundle, ran Gitleaks, wrote checksums and restore instructions, and uploaded a temporary seven-day artifact. The artifact was source-only and did not contain Supabase data or secrets.
- Archive checks passed: 112 refs, 1,457 commits at the snapshot; checksum validation, `git bundle verify`, clone and `git fsck --full --no-reflogs`.
- PR #114 merged to main as `af1671019c426709086da597cb24e743e2126e03`; nine CI jobs passed on the final PR head. Privileged workflow confirmations are operator acknowledgements, not independent reviewer approvals.
- The archive predates the latest main changes and is not a current full snapshot. A fresh source archive is required after this documentation update merges.
- No database export, off-provider database archive, alternate database restore, independent Git host or alternate scheduler has been completed.
