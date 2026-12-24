# E.V.O. Guardian — Asset Register

**Purpose:** identify what ASTRION must preserve and how to recover it.  
**Rule:** unknown is a valid status; never mark an asset protected without evidence.  
**Security:** do not enter passwords, API keys, access tokens, private keys, recovery codes, identity documents or customer personal data here.

## Status vocabulary
- **Verified:** checked directly during the current review; include date and evidence.
- **Partial:** some components checked, important gaps remain.
- **Unknown:** not yet checked.
- **At risk:** known weakness or single point of failure.
- **Protected:** independent copy exists and a restore test passed.
- **Not applicable:** reason recorded.

## Inventory

| Asset / system | Criticality | Current known location | Owner/control | Independent copy | Restore test | Status / next action |
|---|---|---|---|---|---|---|
| Main source repository | Critical | GitHub: Astrion-AGI/astrion-core | GitHub org/account access previously verified; recheck | Unknown | Not tested | At risk until independent Git bundle/mirror verified |
| Public website repository | Important | GitHub: Astrion-AGI/Astrion-AGI.github.io | Recheck | Unknown | Not tested | Unknown |
| Canonical project memory | Critical | ASTRION_PROJECT_MEMORY.md in main repo | Repo access | Unknown outside GitHub | Not tested | At risk |
| E.V.O. architecture and agent specifications | Critical | EVO_ARCHITECTURE.md, agents/ | Repo access | Unknown outside GitHub | Not tested | At risk |
| E.V.O. dashboard/source | Important | evo/ in main repo | Repo access | Unknown outside GitHub | Not tested | Unknown |
| Supabase schema and migrations | Critical | Supabase project jrkcehrkgqxueveklpsw; repository migrations | Project access | Export not verified | Not tested | At risk |
| E.V.O. shared records | Important | Supabase public.evo_records | Project access | Export not verified | Not tested | At risk; synthetic-only |
| Supabase private task/control queues | Important | Supabase private schema | Service access | Export not verified | Not tested | At risk; do not expose payloads/secrets |
| GitHub Actions workflows | Important | .github/workflows/ | Repo access | Source is in GitHub | Not tested elsewhere | Partial |
| Domains and DNS | Critical | Public site domain/GitHub Pages; registrar unknown | Unknown | DNS export unknown | Not tested | Unknown |
| Email and recovery accounts | Critical | Provider/account details not recorded here | Founder-controlled; verify | Recovery path unknown | Not tested | Unknown; do not record credentials |
| Provider/API credentials | Critical | Secret stores only; exact inventory must not expose values | Founder/admin control | Recovery/rotation path unknown | Not tested | Unknown; inventory names/owners only |
| IP, authorship and licence evidence | Critical | Git history, project records; formal register absent | Founder/legal owner to verify | Unknown | Not applicable | At risk; provenance and licence audit needed |
| Research and datasets | Important | Repository/project sources; full inventory pending | Varies | Unknown | Not tested | Unknown |
| Build and restore instructions | Critical | Repo docs/workflows; completeness unverified | Engineering | Unknown | Not tested | Partial |
| Payment/finance provider access | Important | Provider accounts; current state must be rechecked | Founder | Recovery path unknown | Not tested | Unknown |

## Required fields for every new asset

- Stable asset ID and human-readable name
- Criticality and data classification
- Legal/operational owner (verified, not assumed)
- Primary provider, account and region (never credentials)
- Dependencies and failure modes
- Export format and last successful export
- Backup location, encryption and access owner
- SHA-256 manifest / integrity evidence
- Last successful restore test and measured RPO/RTO
- Retention/deletion requirements
- Cost and renewal date
- Recovery runbook and responsible role
- Evidence links, verification date and confidence

## Inventory policy

1. Begin read-only.
2. Record only metadata needed for continuity.
3. Never fetch or print secret values.
4. Separate synthetic and real data; do not export real personal data without a reviewed lawful basis and explicit approval.
5. Mark each unknown clearly; do not infer that a service's presence means its data is backed up.
6. Reconcile this register after every material architecture, account, provider or ownership change.

## Verified read-only inventory — 2026-12-24

Evidence gathered through connected GitHub and Supabase read-only operations:

- Main repository: `Astrion-AGI/astrion-core`; default branch `main`; the Guardian work is isolated on `feat/evo-guardian-foundation`.
- Main repository has 12 workflow definitions at the time of inspection. The E.V.O. hosted control worker workflow is `.github/workflows/evo-hosted-control-worker.yml`; it uses a five-minute GitHub Actions schedule and a bounded worker. This is still a GitHub dependency.
- Guardian review PR: #113, head branch `feat/evo-guardian-foundation`; open and not merged at time of this inventory.
- Supabase project ref: `jrkcehrkgqxueveklpsw`. Read-only table inventory found four public application tables (`tenants`, `memberships`, `enquiries`, `evo_records`) and four private E.V.O. control/task tables (`evo_control_commands`, `evo_control_command_events`, `evo_engineering_tasks`, `evo_engineering_task_events`). RLS was reported enabled on all eight inspected tables.
- The inspected public tables contained 1 tenant, 1 membership, 5 enquiries and 3 E.V.O. records. Enquiries are marked synthetic in the project baseline; do not assume that all future data is synthetic.
- Supabase migration inventory returned 16 applied migrations through `20261224123652 evo_persistent_browser_command_lane`.
- E.V.O. control queue contained 199 historical commands: 160 completed and 39 failed; no queued or running status appeared in the status grouping. One engineering task existed: `evo-readiness-audit-2026-12`, blocked at revision 3. Its note records that a previous PR was complete but merge/runtime activation and Actions-secret decisions remained gated. This blocked task was not modified.
- No independent Git mirror, off-GitHub archive, alternate database restore or alternate E.V.O. scheduler was verified.
- A local full Git mirror attempt failed because the execution container could not resolve `github.com`; no local bundle was created.

### Immediate implications

1. The existing E.V.O. worker is a bounded GitHub Actions consumer, not a provider-independent execution service.
2. The private control queue is historical/audited but currently shows no pending work; the single engineering task is blocked. Do not claim an active autonomous engineering task is currently running.
3. The available owner-facing enqueue function requires an authenticated owner identity. Do not bypass it by inserting a forged `requested_by` value or impersonating the owner through service-role SQL.
4. The current Supabase inventory is metadata-only; no secret values, customer payloads or production exports were retrieved.
5. RLS being enabled is not a complete security audit. Policies, grants, functions, storage, auth recovery and secret exposure still require separate review.

### Supabase security/health checks — 2026-12-24

- Project `astrion-business-assistant` is `ACTIVE_HEALTHY`, region `eu-west-1`, PostgreSQL 17.12.
- Supabase advisor reports leaked-password protection disabled (warning).
- Advisor flags two authenticated SECURITY DEFINER RPCs: `evo_enqueue_workspace_command` and `evo_get_workspace_command`. Read-only privilege checks confirm `anon` cannot execute them; `authenticated` can. Source review found owner-membership, caller/requester and command allowlist checks, plus fixed search paths. Regression tests remain required.
- Four private E.V.O. tables have RLS enabled and no policies; inspected table grants list only `service_role` for these tables. Preserve the private schema boundary and add negative access tests.
- Active Edge Function `api` is version 34 with platform `verify_jwt=false`; source performs explicit `auth.getUser(accessToken)` validation before non-health routes. Health route is public and should remain non-sensitive. Regression tests required for every route.
- Advisor also reports two unindexed foreign keys and three unused indexes; no index changes were made.
- These checks do not prove a database backup exists or can be restored. Backup retention and restore status remain unknown.

