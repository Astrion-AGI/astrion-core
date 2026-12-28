# DMP activation readiness — verified blockers

Last checked: 2026-12-28

This document records read-only checks against the live Supabase project and the
repository migration directory. It does not authorize a production migration,
database mutation, project restore, merge, deployment, or DMP activation.

## Current verified state

- Supabase project: `astrion-business-assistant` (`jrkcehrkgqxueveklpsw`).
- Project status: `ACTIVE_HEALTHY`.
- Organization plan: Free.
- PostgreSQL: 17.12.
- Live migration ledger: 30 rows.
- Repository migration directory on this branch: 32 SQL files (30 pre-DMP
  files plus two staged DMP migrations).
- DMP migration `20261228140000_dmp_dual_mission_sprints.sql` is present in
  this branch and is not recorded as applied in the live ledger.
- Hosted DMP remains disabled. No environment flags were changed.
- The hosted control-worker workflow now forwards `ASTRION_EVO_DMP_ENABLED`,
  `ASTRION_DMP_MIGRATION_VERIFIED`, and `ASTRION_DMP_BACKUP_VERIFIED` from
  explicit repository variables, each defaulting to `false`. No repository
  variable was changed; this prepares the wiring without activating DMP.
- A scheduled hosted E.V.O. control-worker run on `main` was observed on
  2026-12-28 (run `52306388992`). It started successfully, but its Codespace
  provisioning step deferred because the existing Codespace was not already
  running; the workflow explicitly refused an automatic wake after usage
  visibility returned HTTP 403. This is evidence of a bounded hosted controller
  run, not evidence of a persistent DMP worker cycle.

## Migration reconciliation findings

The live ledger and repository files cannot currently be reconciled by a
one-to-one filename/version match.

### Historical migration files recovered

All seven previously missing live migration files were found on the existing
`feat/evo-durable-recovery` branch (source branch head
`f279a310e0b2219831cae44d4486bee5c23e4b30`) and restored byte-for-byte to this
DMP branch. Their source blob SHAs were verified before copying:

| Live version | Recovered repository file | Source blob SHA |
|---|---|---|
| 20261225150308 | `20261225150308_evo_command_lease_heartbeat.sql` | `ffa98c735ebb03e70b79ab270b58ba079baca5d6` |
| 20261225150310 | `20261225150310_evo_engineering_task_leases.sql` | `5a330c539e2bea3262bf1cf6f7284373924d7193` |
| 20261225150313 | `20261225150313_evo_hosted_engineering_task_read.sql` | `c6895df9c0250d9f5f19c180864461f112dfa354` |
| 20261225150314 | `20261225150314_evo_hosted_engineering_task_read_constraint.sql` | `a599cf08d776ca5488854a4d23cec44826ba3f59` |
| 20261225150508 | `20261225150508_evo_retire_legacy_codespace_write_commands.sql` | `ef1138a19a0f5ed7c26440df0bad93d1ad918440` |
| 20261225150509 | `20261225150509_evo_authorized_event_worker_wake.sql` | `657573659a44ebc20c7a6dbb3afc942a53ddbbf7` |
| 20261225150511 | `20261225150511_evo_disable_implicit_codespace_start.sql` | `f342e40c524e7bb6b191c10c4be63e84d8a90597` |

The live ledger now has no migration *names* absent from the repository. This
is source recovery only; it does not prove that every historical SQL file is
identical to the exact SQL originally applied in production.

### Read-only semantic checks against the live schema

A catalog/function inspection confirmed the expected effects of the seven
recovered migration names are present in the live database:

- `public.evo_heartbeat_command(uuid)` exists.
- `private.evo_engineering_task_lease_events` exists.
- `public.evo_claim_engineering_task(text)` and
  `public.evo_heartbeat_engineering_task(text,text)` exist.
- `public.evo_authorize_hosted_worker_wake(uuid)` exists.
- The live command constraint currently includes
  `workspace_apply`/`workspace_test` in its main allowlist **and** has a
  separate terminal-only clause. The main allowlist makes that terminal-only
  clause ineffective, so new queued/running rows are still permitted. The
  live `evo_enqueue_workspace_command` allowlist also still accepts both.
- The repository migration
  `20261227131000_evo_racing_dispatch_queue_constraint.sql` contains the same
  contradiction despite its terminal-only comment. The staged DMP migration first marks any queued/running legacy
  write/test rows failed, then removes both commands from the active constraint
  array and owner enqueue RPC while preserving the separate terminal-state
  clause so existing terminal audit rows remain readable.
- The live `evo_enqueue_workspace_command(text,jsonb)` function currently
  **does contain an implicit `codespaces_start` insert** for certain ordinary
  commands. This contradicts the intended effect of
  `20261225150511_evo_disable_implicit_codespace_start.sql`.
- The later repository migration
  `20261226195000_evo_hosted_racing_dispatch.sql` contains the same implicit
  Codespace-start insertion while replacing `evo_enqueue_workspace_command`;
  the live function body matches that replacement pattern. This is a verified
  regression in the migration sequence, not a hypothetical DMP-only risk.
- The live queue constraint and owner result-read function include
  `browser_health`, but the current live enqueue function omits it. The live
  enqueue allowlist also omits `engineering_task_read`, although the claim and
  read paths support it.
- The staged DMP command-lane migration removes implicit startup, restores
  owner enqueue for passive `browser_health` with an empty-payload rule, routes
  it only to the Codespace lane (not hosted claim/wake), and adds
  `engineering_task_read` plus the DMP commands to the appropriate owner and
  hosted-controller allowlists. Regression tests cover these invariants.

These checks establish that several historical migration effects exist, but
also expose a later replacement regression. The remaining version-prefix
differences and the second racing-dispatch ledger row still require
reconciliation.

### Remaining ledger/repository discrepancies

The live ledger contains two rows named `evo_hosted_racing_dispatch`
(versions `20261226195737` and `20261227130913`), but only one corresponding
repository file exists (`20261226195000_evo_hosted_racing_dispatch.sql`). A
search across the current racing-related branches found no distinct
`20261227130913` migration file. Do not synthesize it.

Three repository migration names are not recorded in the live ledger:
`evo_created_by_index` and the two proposed DMP migrations
(`dmp_dual_mission_sprints`, `dmp_hosted_command_lane`). The latter two
are intentionally unapplied.

Fourteen shared migration names still have version-prefix differences between
the live ledger and repository filenames. These include `initial_tenant_core`,
`security_hardening`, `evo_shared_core`,
`evo_supervised_browser_commands`, `evo_github_readonly_commands`,
`evo_engineering_task_store`, `evo_hosted_agent_command_lane`,
`evo_persistent_browser_command_lane`, `evo_owner_task_result_access`,
`evo_browser_health_command`, `evo_browser_health_queue_constraint`,
`evo_hosted_racing_dispatch`, `evo_racing_dispatch_queue_constraint`,
and `evo_hosted_browser_command_lane`.

Do not edit `supabase_migrations.schema_migrations`, delete ledger rows, replay
migrations, or apply DMP to force parity. Preserve the live ledger as evidence.
For the remaining version differences, inspect Git history and compare SQL
semantics against the live schema before proposing a reviewed reconciliation.

## Backup and restore gate

Supabase's current Database Backups documentation states that automatic daily
backups are provided for Pro, Team, and Enterprise projects. It recommends
that Free-tier projects regularly export data using Supabase CLI `db dump`
and maintain off-site backups.

Therefore, this Free-plan project must not be described as protected by
automatic daily database backups.

Required before any DMP migration:

1. Create a consistent logical export using the supported Supabase CLI/Postgres
   dump path, without changing the production schema.
2. Encrypt the export before it leaves the trusted runner.
3. Store it in an independent off-site destination with access controls and
   retention independent of this Supabase project and public Git repository.
4. Record a cryptographic checksum, export timestamp, project ref, schema
   version, and artifact inventory; never record credentials.
5. Restore the export into an isolated local PostgreSQL/Supabase-compatible
   environment. Do not restore over production.
6. Verify schema objects, row counts/checksums for critical tables, RLS/policies,
   functions/triggers, and separately inventory Storage object bytes (database
   dumps do not contain Storage object contents).
7. Retain a signed/immutable restore report and repeatable recovery procedure.

No approved off-site destination credentials or independent restore evidence
were available during this check. GitHub Actions artifacts alone are not an
acceptable long-term backup destination. Do not enable a paid PITR add-on or
create a Supabase branch/project without explicit cost approval.

## Release sequence

1. Recover historical migration SQL (the seven live-only files are now
   restored) and reconcile the remaining version and duplicate-ledger identities.
2. Establish encrypted off-site logical backups and complete an isolated restore.
3. Run DMP migration security checks against an isolated database.
4. Obtain explicit owner approval for the production DMP migration.
5. Apply the migration only after steps 1–4 pass.
6. Run multi-worker, restart, duplicate-claim, provider-outage, lease-expiry,
   tenant-isolation, and GUARDIAN audit-tampering tests.
7. Obtain explicit owner approval before enabling the three hosted DMP gates.
8. Demonstrate both missions in one real hosted worker cycle and retain evidence.

Until every gate passes, DMP stays disabled in production. The assistant may
apply the DMP task-intake policy immediately, but must distinguish that from
the hosted runtime.


## Additional hosted command-lane defect found — 2026-12-28

Read-only inspection of the live function definitions showed that the hosted
worker's Node allowlist already recognizes `dmp_start`, `dmp_resume`, and
`dmp_status`, but the live SQL queue functions do not route them:
- `evo_enqueue_workspace_command` rejects those command names.
- `evo_claim_controller_command` does not claim them.
- `evo_authorize_hosted_worker_wake` does not authorize their owner-bound wake.
- `evo_claim_command` does not explicitly exclude them from the Codespace lane.

A staged migration `20261228150000_dmp_hosted_command_lane.sql` now updates
the four SQL function boundaries (owner enqueue, hosted claim, Codespace
exclusion, and hosted wake authorization) plus the table-level command
constraint. It routes DMP commands and the hosted engineering source-read
command only through the hosted controller. It explicitly preserves the
historical no-implicit-Codespace-start rule: only an explicit owner lifecycle
command may start a Codespace. Deterministic tests cover all five boundaries,
the owner allowlist, and the no-implicit-start invariant. This is branch-only
code: it has not been applied to Supabase. The migration-ledger and
backup/restore release gates still block any production application.


## Timestamp and duplicate-entry forensic pass — 2026-12-28

The repository tree and live ledger were re-read independently. The following
name matches are confirmed, but their timestamp prefixes differ:

| Live ledger version | Live name | Repository migration file |
|---|---|---|
| 20261216170945 | initial_tenant_core | 202612160001_initial_tenant_core.sql |
| 20261216171021 | security_hardening | 202612160002_security_hardening.sql |
| 20261219212637 | evo_shared_core | 202612190001_evo_shared_core.sql |
| 20261221205612 | evo_supervised_browser_commands | 20261221210000_evo_supervised_browser_commands.sql |
| 20261222170659 | evo_github_readonly_commands | 20261222153000_evo_github_readonly_commands.sql |
| 20261223224328 | evo_engineering_task_store | 20261223220500_evo_engineering_task_store.sql |
| 20261224120810 | evo_hosted_agent_command_lane | 20261224120000_evo_hosted_agent_command_lane.sql |
| 20261224123652 | evo_persistent_browser_command_lane | 20261224133000_evo_persistent_browser_command_lane.sql |
| 20261225001230 | evo_owner_task_result_access | 20261225000100_evo_owner_task_result_access.sql |
| 20261225001713 | evo_browser_health_command | 20261225000200_evo_browser_health_command.sql |
| 20261225001756 | evo_browser_health_queue_constraint | 20261225000300_evo_browser_health_queue_constraint.sql |
| 20261226195737 | evo_hosted_racing_dispatch | 20261226195000_evo_hosted_racing_dispatch.sql |
| 20261227130917 | evo_racing_dispatch_queue_constraint | 20261227131000_evo_racing_dispatch_queue_constraint.sql |
| 20261227131445 | evo_hosted_browser_command_lane | 20261227132000_evo_hosted_browser_command_lane.sql |

This is a name-based candidate map, not proof of byte-for-byte applied SQL.
The migration ledger stores version/name metadata, not the SQL body. The
repository timestamps are not safe substitutes for the live versions.

### Duplicate racing row: additional evidence, still unresolved

The live ledger also contains a second row named
`evo_hosted_racing_dispatch` at version `20261227130913`, for which no
same-named repository migration file exists.

A Git history check found that commit
`631aa44a972e46d61e86ca4ccca674ad22520287`, authored at
`2026-12-27T13:09:09Z`, added
`20261227131000_evo_racing_dispatch_queue_constraint.sql`. Its SQL defines
the racing queue constraint, including the known contradictory
workspace_apply/workspace_test allowlist. The live constraint inspected
read-only has that same behavior. The duplicate ledger version is only four
seconds after that commit, which is a useful forensic lead.

However, the live ledger also separately records
`evo_racing_dispatch_queue_constraint` at `20261227130917`, and neither the
ledger nor the current Git tree proves which exact SQL body was associated
with `20261227130913`. Therefore do not relabel, delete, or collapse either
ledger row. Obtain the original migration execution/audit record or another
trusted historical artifact before assigning the second row an identity.

### Reconciliation rule

For each candidate pair above, verify the historical Git blob and commit
ancestry, compare its SQL effects with the live catalog, and record the
evidence and uncertainty. Treat the duplicate racing row as a separate
unresolved identity. Do not change migration filenames, rewrite ledger
metadata, replay SQL, or apply DMP merely to make the counts line up.


## Revalidation — exact live ledger and current PR head (2026-12-28)

A fresh read-only `list_migrations` call confirms the live ledger contains exactly
30 rows. The two racing entries are distinct rows:

- `20261226195737 / evo_hosted_racing_dispatch`
- `20261227130913 / evo_hosted_racing_dispatch`
- `20261227130917 / evo_racing_dispatch_queue_constraint`

This resolves a transcription inconsistency in earlier notes: the queue-constraint
row is `20261227130917`, not `20261227130913`. It does **not** resolve the
identity of the second `evo_hosted_racing_dispatch` row.

The Git commit `631aa44a972e46d61e86ca4ccca674ad22520287` (created
`2026-12-27T13:09:09Z`) adds the current repository file
`20261227131000_evo_racing_dispatch_queue_constraint.sql`. Its SQL matches
the live queue-constraint behavior, including the contradictory active
allowlist for legacy write/test commands. This is strong evidence for the
queue-constraint migration's semantic identity, but it is not evidence for
the separate `20261227130913` ledger row's SQL body. That duplicate remains
unresolved; no ledger edits or filename changes are justified.

The current PR head is `3dab97c7d038e2d4f8a6beecf2c10135e8d3d72c`.
All five GitHub Actions workflows completed successfully on this exact head:
DMP runtime, hosted repository operations, remote worker, browser agent, and
ASTRION quality checks. This supersedes earlier statements that some checks
were still running on older heads.

No production SQL, migration ledger, backup destination, secret, repository
variable, activation gate, merge, or deployment was changed by this
revalidation.


## Racing duplicate provenance — PR #285 cross-check (2026-12-28)

A repository PR-history search found PR #285, titled
`fix(evo): admit racing proposal dispatch in durable queue`:

- PR #285 merged at `2026-12-27T13:09:10Z`.
- Its merge commit is `631aa44a972e46d61e86ca4ccca674ad22520287`.
- Its only changed file is
  `supabase/migrations/20261227131000_evo_racing_dispatch_queue_constraint.sql`.
- The merge commit diff contains the exact 29-line SQL currently present in
  that repository file.
- The live ledger contains a second
  `evo_hosted_racing_dispatch` row at `20261227130913`, three seconds after
  the PR merge, and a separate
  `evo_racing_dispatch_queue_constraint` row at `20261227130917`, seven
  seconds after the PR merge.

This timing plus the exact merged SQL and live catalog behavior make it
highly likely that the `20261227130913` duplicate row was created when the
PR #285 migration was applied, with an incorrect/reused migration name.
However, the migration ledger alone does not store SQL content, and no
migration-execution log/audit record has yet been retrieved. Therefore this
is a strong provenance hypothesis, not proof of the exact applied SQL body.
Keep both ledger rows intact. The safe resolution is to preserve the
historical evidence and record the likely association without rewriting
either migration identity.


### Execution-evidence check — PR #285 merge window (2026-12-28)

A further read-only check covered the UTC interval
`2026-12-27T13:00:00Z` through `2026-12-27T13:30:00Z`:

- Supabase unified logs returned no rows for `postgres_logs`,
  `function_logs`, or `function_edge_logs` in that interval. This means the
  connected log view supplied no migration-execution evidence; it does not
  establish that no migration ran.
- GitHub Actions on merge commit
  `631aa44a972e46d61e86ca4ccca674ad22520287` include successful push
  runs `52113332475` (ASTRION quality checks) and `52113332504` (E.V.O. Hosted
  Control Worker). The quality run's PostgreSQL job applied repository
  migrations to its isolated test container and passed its queue/lease/audit
  and tenant-isolation checks. The hosted worker run's bounded queue-consumer
  job also completed successfully.
- These CI runs verify the merged repository state and its test behavior;
  they do not identify the SQL body associated with either live ledger row,
  nor prove that PR #285's migration was applied to production. No workflow
  artifacts were retained for either run.

The `20261227130913 / evo_hosted_racing_dispatch` identity therefore remains
unresolved. The PR #285 association remains a strong hypothesis only. No
production state or migration metadata was changed.
