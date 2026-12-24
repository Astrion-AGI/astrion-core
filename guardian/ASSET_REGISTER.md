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
| Main source repository | Critical | GitHub: Astrion-AGI/astrion-core | GitHub org/account access previously verified; recheck | Verified local archive file exists in current ChatGPT session; independent durable copy not confirmed | Git bundle verified and clone/fsck passed | Partial; move archive to independently controlled durable storage |
| Public website repository | Important | GitHub: Astrion-AGI/Astrion-AGI.github.io | Recheck | Unknown | Not tested | Unknown |
| Canonical project memory | Critical | ASTRION_PROJECT_MEMORY.md in main repo | Repo access | Included in source archive snapshot | Included in Git restore test | Partial; separate archive copy not confirmed |
| E.V.O. architecture and agent specifications | Critical | EVO_ARCHITECTURE.md, agents/ | Repo access | Included in source archive snapshot | Included in Git restore test | Partial; separate archive copy not confirmed |
| E.V.O. dashboard/source | Important | evo/ in main repo | Repo access | Included in source archive snapshot | Included in Git restore test | Partial; separate archive copy not confirmed |
| Supabase schema and migrations | Critical | Supabase project jrkcehrkgqxueveklpsw; repository migrations | Project access | Migration source in Git; live database export not verified | Not tested | At risk; no verified database dump |
| E.V.O. shared records | Important | Supabase public.evo_records | Project access | Export not verified | Not tested | At risk; synthetic-only baseline, future data classification required |
| Supabase private task/control queues | Important | Supabase private schema | Service access | Export not verified | Not tested | At risk; do not expose payloads/secrets |
| GitHub Actions workflows | Important | .github/workflows/ | Repo access | Included in Git source archive | Git restore test passed | Partial |
| Domains and DNS | Critical | Public site domain/GitHub Pages; registrar unknown | Unknown | DNS export unknown | Not tested | Unknown |
| Email and recovery accounts | Critical | Provider/account details not recorded here | Founder-controlled; verify | Recovery path unknown | Not tested | Unknown; do not record credentials |
| Provider/API credentials | Critical | Secret stores only; exact inventory must not expose values | Founder/admin control | Recovery/rotation path unknown | Not tested | Unknown; inventory names/owners only |
| IP, authorship and licence evidence | Critical | Git history, project records; formal register absent | Founder/legal owner to verify | Included in Git source archive snapshot | Git restore test passed; legal provenance review absent | At risk; provenance and licence audit needed |
| Research and datasets | Important | Repository/project sources; full inventory pending | Varies | Unknown | Not tested | Unknown |
| Build and restore instructions | Critical | Repo docs/workflows; completeness unverified | Engineering | Included in Git source archive snapshot | Git restore test passed | Partial |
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

- Main repository: `Astrion-AGI/astrion-core`; default branch `main`.
- E.V.O. hosted control worker workflow: `.github/workflows/evo-hosted-control-worker.yml`; five-minute GitHub Actions schedule and bounded worker. This remains a GitHub dependency.
- Supabase project ref: `jrkcehrkgqxueveklpsw`. Four public application tables (`tenants`, `memberships`, `enquiries`, `evo_records`) and four private E.V.O. control/task tables (`evo_control_commands`, `evo_control_command_events`, `evo_engineering_tasks`, `evo_engineering_task_events`). RLS enabled on all eight inspected application tables.
- Public application row counts at that review: 1 tenant, 1 membership, 5 enquiries and 3 E.V.O. records. Enquiries were marked synthetic in the project baseline; do not assume future data is synthetic.
- Migration inventory previously returned 16 applied migrations through `20261224123652 evo_persistent_browser_command_lane`.
- E.V.O. control queue contained 199 historical commands: 160 completed and 39 failed; no queued or running status appeared in the status grouping. One engineering task existed: `evo-readiness-audit-2026-12`, blocked at revision 3. It was not modified.
- The initial Guardian source archive passed Gitleaks, Git bundle verification, SHA-256 verification, clone and fsck checks. It contained 112 refs and 1,457 commits at its snapshot. A local archive file was verified in the ChatGPT session, but independent durable storage was not confirmed.
- No independent Git mirror, off-GitHub durable archive, alternate database restore or alternate E.V.O. scheduler was verified.

### Immediate implications

1. The existing E.V.O. worker is a bounded GitHub Actions consumer, not a provider-independent execution service.
2. The private control queue is historical/audited but showed no pending work; the single engineering task was blocked. Do not claim an active autonomous engineering task is currently running.
3. The owner-facing enqueue function requires an authenticated owner identity. Do not bypass it with a forged `requested_by` value or service-role SQL.
4. RLS being enabled is not a complete security audit. Policies, grants, functions, storage, auth recovery and secret exposure require separate review.

### Supabase security/health checks — 2026-12-24

- Project `astrion-business-assistant` is `ACTIVE_HEALTHY`, region `eu-west-1`, PostgreSQL 17.12.
- Supabase advisor reports leaked-password protection disabled (warning).
- Advisor flags two authenticated SECURITY DEFINER RPCs: `evo_enqueue_workspace_command` and `evo_get_workspace_command`. `anon` cannot execute them; `authenticated` can. Source review found owner-membership, caller/requester and command allowlist checks, plus fixed search paths. Regression tests remain required.
- Four private E.V.O. tables have RLS enabled and no policies; inspected table grants list only `service_role`. Preserve the private schema boundary and add negative access tests.
- Active Edge Function `api` is version 34 with platform `verify_jwt=false`; source performs explicit `auth.getUser(accessToken)` validation before non-health routes. Regression tests required.
- Advisor reports two unindexed foreign keys and three unused indexes; no index changes were made.

### Supabase backup readiness recheck — 2026-12-24

- Organization `Astrion-AGI` is on Supabase Free plan (`tier_free`); project remains `ACTIVE_HEALTHY`, PostgreSQL 17.12, region `eu-west-1`.
- Current read-only metadata query: 4 public tables, 4 private tables, 0 public/private application tables with RLS disabled, 0 Storage buckets and 0 Storage object metadata rows.
- Supabase's current Database Backups documentation says automatic daily backups are for Pro, Team and Enterprise plans; Free projects should regularly export with Supabase CLI `db dump` and keep off-site copies. Thus no automatic daily backup is assumed for this project.
- Supabase CLI export requires a database connection string and a client environment with the CLI/container runtime. The connected Supabase tools expose SQL and metadata operations but no database dump/download operation. No database password or connection string was retrieved.
- Supabase CLI `db dump` excludes managed Auth and Storage schemas, so it does not include Auth user records, password hashes, MFA factors, refresh tokens or Storage object bytes. Custom application data may still be sensitive; encrypt it before remote storage, exclude it from Git, and restrict access. No live DB dump was created or transferred.
- Supabase Storage currently has no buckets or objects according to the read-only metadata query; continue rechecking if the application begins using Storage.
- Current status: database backup **not verified**; independent database restore **not tested**; RPO/RTO **unknown**.

### Source preservation evidence — 2026-12-24

- Guardian workflow run: `51654224862`; successful Gitleaks v8.30.1 scan over all reachable refs with no unapproved findings.
- Archive: `astrion-core-preservation-51654224862.zip`; SHA-256 `54949d90bcece1106c90245e486968d8f6bbcbdde488ac5d197da0229cbe8be7`.
- Verified bundle: 112 refs, 1,457 commits; checksum validation, `git bundle verify`, clone and `git fsck --full --no-reflogs` passed.
- Archive snapshot predates subsequent workflow-trigger cleanup and PR #114 merge. Current main has advanced beyond the archived snapshot; generate a fresh archive after this documentation change is merged.
- GitHub artifact retention was 7 days. The ChatGPT session archive is not an independently durable backup. Dropbox transfer was not completed.


### Migration ledger reconciliation finding — 2026-12-24

- A read-only comparison found 16 live Supabase migration records and 17 files in `supabase/migrations/`. Sixteen file names correspond to the 16 live migration names; eight matching migration names have timestamp prefixes that differ between the live ledger and repository filenames. One additional local migration file is not recorded as applied.
- Mismatches: `initial_tenant_core` (live `20261216170945`, file `202612160001`); `security_hardening` (live `20261216171021`, file `202612160002`); `evo_shared_core` (live `20261219212637`, file `202612190001`); `evo_supervised_browser_commands` (live `20261221205612`, file `20261221210000`); `evo_github_readonly_commands` (live `20261222170659`, file `20261222153000`); `evo_engineering_task_store` (live `20261223224328`, file `20261223220500`); `evo_hosted_agent_command_lane` (live `20261224120810`, file `20261224120000`); `evo_persistent_browser_command_lane` (live `20261224123652`, file `20261224133000`).
- The extra local file is `202612210001_evo_created_by_index.sql`, which creates `public.evo_records(created_by)` index `evo_records_created_by_idx`. The live migration ledger does not contain version `202612210001`, and a read-only `pg_indexes` query did not find that index. Treat it as a pending migration candidate, not an applied change.
- The other eight findings are migration-history/version-prefix discrepancies, not proof that live schema differs from source. They can cause local/remote migration status confusion and possible attempted reapplication if future deployment is run without reconciliation.
- No migration repair, schema change, or reapplication was performed. The missing index may explain one unindexed foreign-key warning, but no causal claim is made without full advisor reconciliation. Treat future `db push` and migration repair as gated until a backup exists and the owner-approved reconciliation is tested in an isolated branch.
