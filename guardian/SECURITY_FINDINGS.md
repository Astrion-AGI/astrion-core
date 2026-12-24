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
**Status:** remediated for explicit declarations in all 13 workflow files as of 2026-12-24. Five Codespaces workflows use `permissions: {}`; workflows requiring repository reads declare `contents: read`, and the emergency cleanup workflow retains only its required `actions: write` plus `contents: read`. PR #121 separately proposes removing the unnecessary `actions: write` permission from the preservation workflow; it is not merged.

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


## Follow-up verification — hosted controller and credential flow — 2026-12-24

### Positive controls verified in live source and database metadata

- The hosted controller's queue claim and completion RPCs are SECURITY DEFINER with fixed search_path values and are executable only by service_role and the database owner; no anon or authenticated grant was returned.
- The controller claim RPC selects only the explicit controller command allowlist, uses row locking with FOR UPDATE SKIP LOCKED, and assigns a two-minute lease. Browser/Codespaces commands are partitioned from the hosted controller's command queue.
- The completion RPC only retries a narrow read-only command set. Mutating/engineering commands are not automatically replayed after worker failure.
- The owner-facing enqueue RPC requires a non-null auth.uid() and an owner membership, validates a fixed command allowlist, bounds payload size, and rejects caller-supplied payloads for Codespaces lifecycle commands.
- The owner-facing get RPC binds the requested row to requested_by = auth.uid() and owner membership, and returns only a limited command subset. Both owner-facing RPCs remain intentionally executable by authenticated; keep adversarial authorization tests rather than revoking them blindly.
- The public Edge Function api has verify_jwt=false, but all non-health routes first require a Bearer token and call supabase.auth.getUser(accessToken). It constructs its database client with the caller's bearer token and publishable/anon key, not a service-role key. The /health GET route is deliberately unauthenticated and reports only service mode and whether provider keys are configured.
- The hosted controller removes the Supabase backend/service-role credential from the child browser server's environment. The child browser API uses a separate local token file; the backend credential remains with the controller process.
- The Codespaces bootstrap pipes an encoded SSH session payload to the remote shell, removes the temporary base64 payload from the Node process environment, and starts the supervisor/worker with the backend credential in their process environment. The browser server is launched with the backend key explicitly unset.
- The Codespaces secret bridge encrypts values with GitHub's Codespaces public key before writing the two repository-scoped Codespaces secrets. It prints names/status only, not secret values.

### SNT-010 — Hosted controller holds high-impact backend credentials

**Severity:** High (credential blast radius; no compromise evidence)

**Evidence:** .github/workflows/evo-hosted-control-worker.yml injects ASTRION_SUPABASE_BACKEND_KEY and ASTRION_CODESPACES_TOKEN into a scheduled hosted GitHub Actions runner, and optionally ASTRION_GROQ_API_KEY. The worker uses the backend credential to call Supabase REST/RPC endpoints and the Codespaces token for account/API visibility. The same workflow is scheduled every five minutes and can also be manually dispatched. Its workflow-file push trigger is limited to edits of that workflow on main.

**Risk:** A malicious or compromised change to the worker/workflow, dependency chain, runner process, or a sufficiently privileged repository workflow operator could access credentials available to that job. The backend key's exact format, privilege level and scope are not exposed by the connected tools; the workflow's variable name and service-role fallback in code are not sufficient to prove which key type is configured.

**Mitigation:** establish the actual backend key type and rotation/recovery owner without disclosing its value; prefer a dedicated narrowly scoped broker over a project-wide service-role key; isolate the controller job from unrelated build/test jobs; restrict who can dispatch/modify credential-bearing workflows; add protected reviewer/environment controls where supported; keep dependencies pinned and lockfiles audited; never print environment values or upload process environments/logs.

**Status:** architecture and source reviewed read-only. No secret value, token scope, environment setting, or credential was accessed or changed. No evidence of compromise established.

### SNT-011 — Codespaces bootstrap transports backend credential to persistent worker

**Severity:** High (sensitive credential delivery path; no compromise evidence)

**Evidence:** .github/workflows/evo-codespace-regenerate-session.yml reads the backend key in a GitHub-hosted runner and pipes an encoded payload over gh codespace ssh to the target Codespace. The remote supervisor and controller worker inherit the credential. The browser server is explicitly launched with the backend/service-role variables unset. The Codespaces secret bridge separately writes repository-scoped Codespaces secrets using GitHub's sealed-box encryption and restarts the named Codespace.

**Risk:** The persistent Codespace and its process environment become part of the trusted computing base for the backend credential. A compromised Codespace user/session, privileged process, remote dependency, or broad GitHub token could expose the key. Base64 encoding is transport formatting, not encryption; transport protection relies on the SSH session and GitHub's secret-encryption API for the separate secret-bridge path.

**Mitigation:** reduce the backend credential's authority; ensure only the dedicated worker process can access it; prevent shell tracing, environment dumps, debug artifacts and logs from exposing it; verify Codespaces access and token scope/expiry; consider a narrow command broker that keeps the database key off the Codespace entirely. Any redesign must preserve owner identity, task-scoped authorization, audit events and fail-closed behavior.

**Status:** code path reviewed read-only. No SSH session was opened and no Codespace, secret, process or credential was changed.

### SNT-012 — Credential-bearing workflows lack verified independent reviewer gate

**Severity:** High (governance/control gap; not proof of unauthorized access)

**Evidence:** credential-bearing Codespaces bridge/bootstrap workflows are manual-only with false-by-default confirmation inputs, but the workflow comments explicitly state that these inputs are operator acknowledgements, not independent reviewer approvals. Repository rulesets returned no entries; the connected GitHub integration could not read the main branch protection endpoint, so branch protection and protected-environment reviewer configuration remain unverified.

**Risk:** Manual dispatch plus a boolean confirmation does not ensure a second person reviewed the workflow code or the requested operation. If a user with sufficient Actions permission can dispatch the workflow, the confirmation gate alone is not a strong separation-of-duties control.

**Mitigation:** verify branch protection, required reviews, CODEOWNERS coverage for .github/workflows/**, and protected GitHub Environment reviewers using an account with the required administration visibility. Do not assume these protections exist or are absent until verified. Keep the manual confirmation gates as an additional safeguard, not a substitute for reviewer controls.

**Status:** not verifiable through the current GitHub integration. No settings were changed.

### SNT-013 — Supabase leaked-password protection remains disabled

**Severity:** Medium

**Evidence:** live Supabase security issue check reports auth_leaked_password_protection as a warning. Supabase checks compromised passwords against HaveIBeenPwned.org when this feature is enabled.

**Mitigation:** enable leaked-password protection in Supabase Auth after confirming compatibility and reviewing the project Auth settings. This is an Auth configuration change and was not made during this audit.

**Status:** open; not changed.

### Review limitations

- The Supabase security check completed and returned two authenticated SECURITY DEFINER warnings plus the leaked-password warning. The private E.V.O. tables remain RLS-enabled without policies and service-role-only grants in the earlier metadata review; this is an intentional private-schema boundary, not an observed public exposure.
- This source review is not a penetration test, credential scan of live secret values, Codespaces host forensic review, or independent account-security review.
- No secret values, GitHub token scopes, Codespaces sessions, external messages, deployments, database rows or schema were changed.


### Workflow permission inventory verification — 2026-12-24

A fresh read-only scan of all 13 workflow files on main found an explicit top-level permissions declaration in every workflow. Five Codespaces workflows declare permissions: {} and therefore grant no default GITHUB_TOKEN permissions. The other workflows declare only the permissions needed for repository read/test or the specific emergency run-deletion action. The preservation workflow still declares actions: write on main; PR #121 proposes removing it and has passing quality CI, but is not merged. This inventory does not establish the scope of separate PATs stored as Actions secrets, nor does it establish branch-protection or environment-review configuration.
