# E.V.O. Guardian — Incident and Recovery Runbook

**Status:** operational draft; rehearse before relying on it.  
**Rule:** preserve evidence, do not destroy the last known-good copy, and do not switch production traffic until validation passes.

## 0. Incident declaration

Record:
- incident ID, UTC start time, reporter and affected provider/account;
- what is unavailable or suspected compromised;
- last known-good source commit and backup timestamp;
- affected services/data classifications;
- actions already taken and evidence references.

Classify:
- **SEV-1:** risk of losing all copies, founder control, or ability to rebuild;
- **SEV-2:** critical provider unavailable/compromised or critical restore failed;
- **SEV-3:** one component degraded but workaround and known-good copy exist;
- **SEV-4:** minor drift or recoverable inconvenience.

Do not put credentials, recovery codes, personal identity documents or customer data into incident notes.

## 1. GitHub unavailable or account inaccessible

1. Do not delete, recreate or overwrite the original repository.
2. Locate the newest verified Git bundle or independent mirror outside the affected GitHub account.
3. Verify its SHA-256 checksum against a separately stored manifest.
4. Run `git bundle verify astrion-core.bundle`.
5. Restore to a new isolated repository/workspace with `git clone astrion-core.bundle astrion-core`.
6. Compare refs, tags, commit count and expected canonical files against the manifest.
7. Run repository tests and build instructions in isolation.
8. Only after validation, establish a new remote on an independently controlled Git host and push restored refs.
9. Record measured RPO/RTO and any missing refs.

**Current evidence:** one source-only Git bundle archive passed checksum, bundle verification, clone and fsck tests. It is available as a session file but its durable off-provider storage is not confirmed. The archive predates the latest main-branch changes, so create a fresh archive after the current Guardian documentation update merges.

**If no independent bundle/mirror exists:** report that recovery is not proven. Use any still-accessible exported files as salvage, preserve the original account state, and do not claim full history recovery.

## 2. ChatGPT/OpenAI unavailable

1. Retrieve canonical ASTRION context from the latest independent knowledge export, not from memory assumptions.
2. Load mission, architecture, agent charters, decision log, task schemas, evaluation cases and runbooks into an approved alternative workspace.
3. Verify provenance, timestamps and hashes.
4. Use a lawful, budget-approved model adapter only after safety/quality evaluation.
5. If no model is available or permitted, continue deterministic checks, backups, inventory and human-reviewed operations without AI.
6. Record any capability regression; do not let a model make governance or ownership decisions.

## 3. Supabase unavailable

1. Preserve the failed service and incident logs; do not run destructive repair.
2. Retrieve versioned migrations, schema, RLS policies, grants, functions, triggers and extension inventory from independent source backup.
3. Confirm a lawful and approved data export exists before restoring any user/customer data.
4. Provision an isolated compatible PostgreSQL target only with explicit approval and a verified cost/security assessment.
5. Apply migrations in order; restore synthetic fixtures first.
6. Validate schema, grants, RLS, functions, triggers and integration tests.
7. Restore approved data only after privacy, retention and integrity checks.
8. Keep production cutover separate and require explicit owner approval.

**Current evidence:** Supabase Free plan; automatic daily backups are not assumed. No logical database export or alternate database restore has been completed. See `guardian/DATABASE_BACKUP_RUNBOOK.md` for the approved preparation and export procedure. Do not claim database recovery is ready.

## 4. Model API unavailable or restricted

1. Stop retry storms; respect provider limits and terms.
2. Mark the adapter unavailable and preserve task state.
3. Try only an already-approved, configured alternative within budget.
4. Run provider conformance, safety, privacy, quality and cost checks.
5. If no adapter passes, route to deterministic/manual operation.
6. Never bypass a provider restriction or use another account to evade it.

## 5. Scheduler/worker unavailable

1. Determine whether the failure is GitHub Actions, Codespaces, Supabase, network or worker code.
2. Check last successful heartbeat and queue lease state.
3. Do not run two consumers against the same queue unless idempotency and lease behavior are verified.
4. Use an alternate runner only after its credentials, permissions, cost ceiling, duplicate protection and audit logs are validated.
5. Run a harmless health-check task first; do not replay business side effects blindly.

## 6. Founder device or account recovery

1. Use founder-controlled recovery channels and offline recovery material stored outside the affected provider.
2. Secure email and identity recovery before changing secondary service accounts.
3. Revoke only confirmed-compromised sessions/tokens using the provider's official recovery path.
4. Preserve one known-good owner access path; never let Guardian revoke the founder's final access.
5. Reconcile ownership and access records after recovery.

## 7. Backup corruption or suspected tampering

1. Quarantine the suspect copy; do not overwrite it.
2. Compare against a separate checksum manifest and known-good version.
3. Restore from another independently controlled copy.
4. Inspect provenance and audit logs for the corruption window.
5. Recreate the suspect backup only after identifying the cause and verifying a clean restore.

## 8. Recovery closure criteria

An incident is not closed until:
- the service/data is restored or a documented degraded mode is accepted;
- hashes and semantic validation pass;
- no critical security finding remains unresolved;
- owner access and stop controls are verified;
- measured RPO/RTO and data loss are recorded;
- root cause, corrective actions, owners and deadlines are recorded;
- the asset register and recovery scorecard are updated.

## 9. Current known limitation

ASTRION has a verified source-only Git bundle snapshot, but no verified independent durable copy outside GitHub/this ChatGPT session. It has no verified Supabase database export, alternate database restore, or alternate E.V.O. scheduler. The source-preservation workflow is manual-only and stores a temporary GitHub Actions artifact; it is not a durable off-provider backup. The Supabase Free plan has no assumed automatic daily backup; a protected CLI export and isolated restore drill remain outstanding. Do not treat any of these recovery paths as operational until tested.
