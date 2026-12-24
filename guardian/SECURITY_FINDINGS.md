# SENTINEL — Initial Security Findings

**Review date:** 2026-12-24  
**Scope:** read-only review of the main repository's 12 GitHub Actions workflow files and current Supabase table/RLS/grant/function metadata.  
**Status:** preliminary; no secrets were retrieved, no settings changed, no production changes made.

Severity is a triage label, not proof of exploitation. Findings require follow-up review and owner approval before configuration changes.

## Positive controls observed

- All eight inspected application/control tables reported RLS enabled.
- The four private E.V.O. tables grant table privileges to `service_role` only in the inspected grants; no `anon` or `authenticated` table grants appeared for those private tables.
- Nine policies were returned for public application tables. Their predicates scope access to authenticated tenant members; record writes also bind `created_by` to `auth.uid()`.
- The inspected SECURITY DEFINER functions had explicit fixed `search_path` settings, rather than inheriting a caller-controlled path.
- `evo_enqueue_workspace_command` checks an authenticated caller and owner membership. `evo_create_engineering_task` is service-role-only. Do not bypass these controls by forging owner identity or inserting task rows directly.
- The hosted control worker workflow explicitly limits its GitHub token permissions to `contents: read`; its separate Supabase/Groq/Codespaces credentials are supplied through repository secrets and were not read.

## Findings

### SNT-001 — Mutable GitHub Action references
**Severity:** Medium  
**Evidence:** the 12 main-branch workflow files inspected reference actions using mutable version tags such as `actions/checkout@v4`, `actions/setup-node@v4`, `actions/upload-artifact@v4`, `actions/setup-python@v5` and `denoland/setup-deno@v2`.  
**Risk:** a tag can move to different code; a compromised or changed upstream action could execute inside a workflow context that may contain secrets or write-capable tokens.  
**Mitigation:** pin every third-party action to a reviewed full commit SHA; use Dependabot/Renovate or a scheduled review to update pins; retain the human-readable version in a comment. Prioritise workflows that handle credentials or write to Codespaces.  
**Status:** open; no workflow action references changed.

### SNT-002 — Secret bridge has privileged side effects
**Severity:** High  
**Evidence:** `.github/workflows/evo-codespaces-secret-bridge.yml` is manually dispatchable and also triggers when that workflow file is pushed to `main`. It uses `ASTRION_CODESPACES_TOKEN` to write repository-scoped Codespaces secrets, then stops and restarts the active Codespace. It reads `ASTRION_SUPABASE_URL` and `ASTRION_SUPABASE_BACKEND_KEY` from Actions secrets.  
**Risk:** a malicious or mistaken approved workflow edit/run could alter the remote execution environment and move a high-impact backend credential into Codespaces. The token's actual scopes/expiry were not inspected.  
**Mitigation:** remove the push trigger after owner review; place the workflow behind a protected GitHub Environment with required reviewers; use a fine-grained, short-lived token with only required permissions; document the exact secret names and rotation/recovery process; require explicit approval for restart. Do not print values or logs containing environment data.  
**Status:** open; no credentials or workflow behavior changed.

### SNT-003 — Remote bootstrap transports backend credentials to Codespaces
**Severity:** High  
**Evidence:** `.github/workflows/evo-codespace-regenerate-session.yml` reads the Codespaces token and Supabase backend key, starts the active Codespace if needed, then sends encoded credential material through the Codespaces SSH session and starts the remote worker. It is manually dispatchable and triggers on push to that workflow file on `main`.  
**Risk:** compromise of the Actions workflow, Codespaces session, remote environment or broad PAT could expose a service-role-equivalent backend credential. Base64 is encoding, not encryption; SSH protects transport but not the remote process/environment.  
**Mitigation:** keep the backend key out of persistent files and logs; use a narrowly scoped server-side broker or short-lived credential where technically possible; add protected-environment approval; remove automatic push trigger after owner review; audit process environment and remote logs; document revocation/rotation.  
**Status:** open; no credentials or workflow behavior changed.

### SNT-004 — Codespace creation can consume limited resources
**Severity:** Medium  
**Evidence:** `.github/workflows/evo-create-browser-codespace.yml` can create a new Codespace on manual dispatch or a push to the workflow file.  
**Risk:** accidental or malicious runs can create billable/limited Codespaces and persistent storage, and may leave an additional execution environment with access to project code.  
**Mitigation:** remove the push trigger; add an approval environment and explicit input for an approved target configuration; enforce maximum count/expiry and a documented cleanup policy; check spending limits before creation.  
**Status:** open; no Codespace was created or changed by this review.

### SNT-005 — Emergency log cleanup deletes forensic evidence
**Severity:** Medium–High  
**Evidence:** `.github/workflows/evo-emergency-log-cleanup.yml` has `actions: write` and deletes a hard-coded workflow run. It is manually dispatchable and also triggers when its own workflow file is pushed to `main`.  
**Risk:** deleting a run can remove evidence needed to investigate compromise or accidental secret exposure. The hard-coded run ID can also become stale or target the wrong run.  
**Mitigation:** export and preserve incident evidence before deletion; remove the push trigger; require protected-environment approval; make the target run an explicit validated input with repository/run ownership checks; record the reason and evidence location.  
**Status:** open; this review did not delete or alter any workflow run.

### SNT-006 — Several workflows rely on PAT-backed capabilities
**Severity:** High  
**Evidence:** workflows reference `ASTRION_CODESPACES_TOKEN` and `ASTRION_SUPABASE_BACKEND_KEY`. The connected tools cannot inspect secret values, token scopes, expiry or account recovery ownership.  
**Risk:** a long-lived broad token or service-role key is a high-value single point of compromise.  
**Mitigation:** inventory names, owners, scope, expiry and recovery route without revealing values; use least-privilege fine-grained credentials; rotate only with an approved, coordinated runbook and tested replacement. Never copy secrets into repository files, logs, artifacts or agent context.  
**Status:** scope/expiry unknown; no secret values accessed.

### SNT-007 — Default GITHUB_TOKEN permissions not explicit in every workflow
**Severity:** Medium  
**Evidence:** several workflow files do not declare a top-level or job-level `permissions` block. Effective default token permissions therefore depend on repository/org settings.  
**Risk:** a future repository-level permission change may silently expand workflow authority.  
**Mitigation:** set explicit minimum permissions in every workflow and job; use `contents: read` or `permissions: {}` where no token access is needed; separate jobs requiring write permissions.  
**Status:** open; repository settings were not changed.

## E.V.O. control-plane state observed

- 199 historical control commands: 160 completed and 39 failed; no queued or running status appeared in the status grouping.
- One engineering task exists, `evo-readiness-audit-2026-12`, blocked at revision 3. It was not modified.
- The owner-facing enqueue function requires an authenticated owner identity. The available Supabase SQL connector does not provide that authenticated user session. Guardian therefore did not impersonate the owner or create a forged command/task.
- This is a current capability boundary: E.V.O.'s hosted worker can process valid queued owner commands, but it is not currently executing a Guardian task.

## Immediate remediation order

1. Review SNT-002 and SNT-003 first: protect the secret-handling and remote-bootstrap paths.
2. Review SNT-005 before any incident-log deletion.
3. Add explicit least-privilege permissions to all workflows.
4. Pin action references to full SHAs.
5. Audit PAT scope/expiry and service-role key exposure paths without retrieving secret values.
6. Re-run SENTINEL review and verify all mitigations with tests.

## Scope limitations

- This was a metadata/source review, not a penetration test or full code audit.
- Secret values, token scopes, GitHub organization/repository security settings, branch protection, environment reviewers, domain registrar controls and external account recovery settings were not accessible through the current connected tools.
- RLS enabled does not by itself prove every policy or function is safe.
- No evidence of compromise was established by this review.

## Additional Supabase security advisor results — 2026-12-24

The Supabase project security/performance/health checks completed and returned the following additional findings:

### SNT-008 — Leaked password protection disabled
**Severity:** Medium (Supabase warning)  
**Evidence:** Supabase Auth advisor reports `auth_leaked_password_protection` disabled.  
**Risk:** users may choose passwords already present in known breach corpora.  
**Mitigation:** enable Supabase Auth leaked-password protection after reviewing current sign-up/password-reset behavior and confirming any compatibility impact. Do not weaken password policy as a workaround.  
**Status:** open; Auth configuration not changed.

### SNT-009 — Authenticated execution of two SECURITY DEFINER RPCs
**Severity:** Medium; requires intentionality review  
**Evidence:** Supabase advisor flags `public.evo_enqueue_workspace_command(p_command text, p_payload jsonb)` and `public.evo_get_workspace_command(p_id uuid)` as executable by the `authenticated` role while SECURITY DEFINER. Direct privilege checks confirmed neither is executable by `anon`; both are executable by `authenticated`.  
**Risk:** SECURITY DEFINER functions execute with owner privileges. A bug in their internal authorization could cross a privilege boundary.  
**Mitigating controls observed:** the enqueue function checks `auth.uid()`, verifies owner membership, restricts allowed commands and validates payload size; the read function filters by caller `requested_by`, owner membership and an allowlist of command types. Their `search_path` values are explicitly fixed.  
**Mitigation:** keep the owner check and allowlist covered by adversarial SQL tests; verify EXECUTE grants remain restricted to `authenticated` and not `anon`; consider moving internal RPCs out of exposed schemas or adding a narrower wrapper only if the product needs it. Do not revoke access blindly because the authenticated owner flow depends on these functions.  
**Status:** open for code/security test review; no grants or functions changed.

### SNT-010 — Private E.V.O. tables have RLS enabled without policies
**Severity:** Informational, expected if service-role-only  
**Evidence:** Supabase advisor reports no RLS policies on four `private.evo_*` tables. The read-only grants inventory showed table privileges for `service_role` only; no `anon` or `authenticated` table grants were listed.  
**Risk:** if a future grant or schema exposure changes, the absence of policies could become a privilege exposure.  
**Mitigation:** preserve the private schema boundary, keep it out of exposed PostgREST schemas, maintain service-role-only grants, and add regression tests that anon/authenticated cannot read or write these tables.  
**Status:** currently consistent with intended service-role-only design; verify on every schema/API configuration change.

### SNT-011 — Public Edge Function disables platform JWT verification
**Severity:** Medium; custom authentication observed  
**Evidence:** active Supabase Edge Function `api`, version 34, has `verify_jwt=false`. Source review shows the function handles a public `/health` GET before authentication, then requires a Bearer token and calls `supabase.auth.getUser(accessToken)` before the remaining application routes.  
**Risk:** platform JWT verification is bypassed at the gateway; every route must maintain correct in-function authentication and authorization.  
**Mitigating controls observed:** the health response exposes only service/mode/configuration booleans and provider names; non-health routes require a validated user token; tenant membership and RLS are used for workspace data.  
**Mitigation:** add automated unauthenticated-route tests for every route, keep health output non-sensitive, and consider enabling platform JWT verification if the function's client flow supports it. Do not flip this setting without compatibility tests.  
**Status:** open for regression coverage; function not redeployed.

### Other Supabase advisor notes

- Two unindexed foreign keys were reported: `private.evo_control_commands.requested_by` and `public.evo_records.created_by`. Informational performance findings; no index migration applied.
- Three unused indexes were reported. Do not drop them based only on an early/low-traffic usage snapshot.
- The project status was `ACTIVE_HEALTHY` in `eu-west-1`, PostgreSQL 17.12.
- The only listed active Edge Function was `api`, version 34.
- No backup retention or restore guarantee was established by these checks. Supabase project health is not backup evidence.



## Guardian remediation proposal — manual-only privileged workflows

**Review date:** 2026-12-24  
**Status:** implemented on a review branch; not merged or deployed.

A proposed change in guardian/manual-approval-sensitive-workflows removes automatic push triggers from SNT-002, SNT-003, SNT-004 and SNT-005 workflows. Each now requires a typed boolean confirmation that defaults to false. The diagnostic cleanup workflow additionally requires an explicit numeric run ID and reason, and verifies repository ownership before deletion.

These confirmations are operator acknowledgements, not independent reviewer approvals. Protected GitHub Environment reviewers and branch protection remain unverified and are not claimed as implemented. No secrets, Codespaces, or workflow runs were modified during preparation.

See guardian/WORKFLOW_APPROVAL_POLICY.md for the policy and remaining validation requirements.
