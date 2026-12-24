# SENTINEL — Initial Security Findings

**Review date:** 2026-12-24  
**Scope:** read-only review of the main repository's GitHub Actions workflow files and current Supabase table/RLS/grant/function metadata.  
**Status:** preliminary; no secrets were retrieved, no settings changed, no production changes made.

Severity is a triage label, not proof of exploitation. Findings require follow-up review and owner approval before configuration changes.

## Positive controls observed

- All eight inspected application/control tables reported RLS enabled.
- The four private E.V.O. tables grant table privileges to `service_role` only in the inspected grants; no `anon` or `authenticated` table grants appeared for those private tables.
- Nine policies were returned for public application tables. Their predicates scope access to authenticated tenant members; record writes also bind `created_by` to `auth.uid()`.
- The inspected SECURITY DEFINER functions had explicit fixed `search_path` settings.
- `evo_enqueue_workspace_command` checks an authenticated caller and owner membership. `evo_create_engineering_task` is service-role-only. Do not bypass these controls.
- The hosted control worker workflow explicitly limits its GitHub token permissions to `contents: read`; its separate credentials were not read.

## Findings

### SNT-001 — Mutable GitHub Action references
**Severity:** Medium  
**Evidence:** workflow files use mutable tags such as `actions/checkout@v4`, `actions/setup-node@v4`, `actions/upload-artifact@v4`, `actions/setup-python@v5` and `denoland/setup-deno@v2`.  
**Risk:** tags can move to different code, including in workflows that handle secrets.  
**Mitigation:** pin third-party actions to reviewed full commit SHAs and automate reviewed updates.  
**Status:** remediated in PR #118: all external actions in the workflow inventory are pinned to full commit SHAs with verified GitHub commit signatures. A CI policy check now rejects non-SHA action references. Future updates must review and pin a verified full SHA.

### SNT-002 — Codespaces secret bridge and remote bootstrap
**Severity:** High  
**Evidence:** `.github/workflows/evo-codespaces-secret-bridge.yml` writes repository-scoped Codespaces secrets and restarts the active Codespace. `.github/workflows/evo-codespace-regenerate-session.yml` transports the Supabase backend key through Codespaces SSH and starts a remote worker.  
**Risk:** compromise of workflow code, token, SSH session or remote environment could expose high-impact credentials.  
**Mitigation:** keep manual dispatch and false-by-default confirmation gates; add protected-environment review if supported; use short-lived least-privilege credentials or a broker; audit remote process/log exposure.  
**Status:** automatic push triggers removed and confirmation gates merged in PR #114. Protected reviewer approval and token scope/expiry remain unverified.

### SNT-003 — Codespace creation and diagnostic run deletion
**Severity:** Medium–High  
**Evidence:** `.github/workflows/evo-create-browser-codespace.yml` can create compute resources; `.github/workflows/evo-emergency-log-cleanup.yml` can delete a workflow run.  
**Risk:** unexpected compute use or loss of forensic evidence.  
**Mitigation:** manual-only dispatch, false-by-default confirmation, explicit validated target/reason, and preserve incident evidence before deletion.  
**Status:** push triggers removed and confirmation/target validation merged in PR #114. No Codespace or workflow run was changed by this review.

### SNT-004 — Codespaces token scope and expiry unknown
**Severity:** High  
**Evidence:** workflows reference `ASTRION_CODESPACES_TOKEN`; connected tools cannot inspect secret values, token scopes, expiry or account recovery ownership.  
**Risk:** a broad or long-lived token is a high-value single point of compromise.  
**Mitigation:** inventory token owner, scope, expiry and recovery route without revealing its value; use least privilege; rotate only through an approved coordinated runbook.  
**Status:** unknown; no secret value accessed.

### SNT-005 — Explicit workflow permissions
**Severity:** Medium  
**Evidence:** some workflows lack a top-level or job-level `permissions` block.  
**Risk:** effective token permissions depend on repository/org defaults and may expand unexpectedly.  
**Mitigation:** declare minimum permissions in every workflow and job; use `permissions: {}` where no token access is needed.  
**Status:** open.

### SNT-006 — Supabase SECURITY DEFINER RPCs
**Severity:** Medium; intentionality review  
**Evidence:** Supabase advisor flags authenticated execution of `public.evo_enqueue_workspace_command` and `public.evo_get_workspace_command`. Source review found owner/requester checks, allowlists and fixed search paths; neither is executable by `anon`.  
**Risk:** authorization bugs in SECURITY DEFINER functions could cross privilege boundaries.  
**Mitigation:** maintain adversarial SQL tests and verify grants; do not revoke blindly because the authenticated owner flow depends on them.  
**Status:** open for regression coverage; no grants or functions changed.

### SNT-007 — Private E.V.O. tables
**Severity:** Informational  
**Evidence:** four private tables have RLS enabled without policies; inspected table grants were service-role-only.  
**Risk:** future schema exposure or grants could undermine the private-schema boundary.  
**Mitigation:** preserve private schema isolation and test that anon/authenticated cannot read or write these tables.  
**Status:** expected current design; verify on configuration changes.

### SNT-008 — Edge Function custom authentication
**Severity:** Medium  
**Evidence:** active Supabase Edge Function `api` has `verify_jwt=false`; source review showed non-health routes validate bearer tokens with `supabase.auth.getUser`.  
**Risk:** every route must preserve correct authentication and authorization.  
**Mitigation:** test unauthenticated access to every route; keep health metadata non-sensitive; do not change gateway verification without compatibility tests.  
**Status:** open for regression coverage; function not redeployed.

### SNT-009 — Codespaces discovery runs automatically with a privileged token
**Severity:** High  
**Evidence:** `.github/workflows/evo-codespace-metadata.yml` had a `push` trigger scoped to changes to that workflow file and used `ASTRION_CODESPACES_TOKEN` to enumerate account Codespaces and read their metadata. Although the workflow did not intentionally mutate Codespaces, the token may carry write-capable scopes, which are not inspectable through the connected tools.  
**Risk:** merging a workflow edit automatically executes the edited workflow with a potentially powerful token. Read-only intended behavior does not neutralize the risk of workflow-code execution under a privileged credential.  
**Mitigation:** remove the push trigger; retain manual dispatch only; verify token scopes/expiry and consider a read-only token for discovery.  
**Status:** remediated in merged PR #117: automatic push trigger removed; manual dispatch retained. No token values or Codespace state were accessed or changed.

## Supabase and recovery observations

- Project was reported `ACTIVE_HEALTHY` in `eu-west-1`, PostgreSQL 17.12. Eight inspected application/control tables had RLS enabled.
- The migration ledger contains 16 records while the repository has 17 migration files; eight version-prefix mismatches and one extra local migration were recorded. No migration was applied or repaired.
- No complete database export, encryption-key recovery or isolated restore has been completed. Project health is not backup evidence.
- The Supabase CLI dump excludes managed Auth/Storage schemas; custom database dumps are not a complete project backup.

## Control-plane and scope limitations

- The owner-facing E.V.O. enqueue function requires an authenticated owner identity. The available SQL connector does not provide that authenticated user session. Guardian did not impersonate the owner or forge a command.
- This was a source/metadata review, not a penetration test. Secret values, token scopes, GitHub organization/repository security settings, protected-environment reviewers and external account recovery settings were not accessible.
- No evidence of compromise was established. No credentials, services, production settings, database data or workflow runs were changed.

## Remediation order

1. Verify Codespaces token scopes and expiry without exposing the token.
2. Complete manual-only gating and protected review for credential-handling workflows.
3. Pin third-party actions to reviewed full SHAs.
4. Declare explicit least-privilege permissions in every workflow.
5. Complete encrypted database export and isolated restore.


## Follow-up verification — 2026-12-24

- PR #117 merged as `45f21c5decd009ea85d449bcb4e894afc461d2df`; Codespaces discovery is manual-only.
- PR #118 pins all external GitHub Actions references to full commit SHAs and adds a repository-wide CI check to prevent mutable action references from returning.
- Each pinned upstream commit was retrieved from its repository's Git reference and its GitHub commit signature verification reported `verified: true` before use. Exact references are recorded in `guardian/ACTION_PINNING_INVENTORY.md`.
