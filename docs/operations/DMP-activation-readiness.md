# DMP activation readiness — verified blockers

## Current mainline correction — 2026-12-29

- PR #481 merged the supervised DMP runtime, independent GUARDIAN/SENTRY workers, bridge integration, two staged DMP migrations, and deterministic/isolated-PostgreSQL tests.
- On the merged commit, the DMP runtime suite, PostgreSQL migration/role integration, isolated encrypted-backup/restore test, E.V.O. Browser Agent tests, E.V.O. Remote Worker tests, and mainline quality checks all passed.
- The isolated backup/restore test uses disposable CI PostgreSQL data. It is **not** an encrypted off-site backup or restore of the live Supabase project.
- PR #482 restores all 30 live migrations under their exact version/name filenames and SQL bodies. Its dedicated DMP workflow passed the strict 30/30 SHA-256 and byte-length regression, exact 35-file inventory, duplicate Racing migration replay, PostgreSQL role-boundary integration, and isolated encrypted-backup/restore checks. PR #482 was squash-merged to main as `57c3ee3a8e80894409a29bcbd6db553de38f4765`.
- Both DMP migrations and the tenant-RPC permission repair remain staged and unapplied. Hosted DMP remains disabled; no production flags, secrets, schema or data were changed by PR #481 or #482.
- Latest hosted-control run `52428284681` explicitly passed the server-side configuration guard, started the bounded hosted worker, and reached its safe stop window. No new command was claimed in that run. Codespaces billing-usage visibility returned HTTP 403 and the Codespace was not already running, so automatic wake remained disabled. DMP gates were explicitly `ASTRION_EVO_DMP_ENABLED=false`, `ASTRION_DMP_MIGRATION_VERIFIED=false`, and `ASTRION_DMP_BACKUP_VERIFIED=false`; no hosted DMP sprint execution is claimed.
- Production activation remains blocked by an independent encrypted off-site production backup and isolated restore, live hosted multi-worker/restart proof, and explicit owner approval.

Last checked: 2026-12-29

This document records read-only checks against the live Supabase project and the
repository migration directory. It does not authorize a production migration,
database mutation, project restore, merge, deployment, or DMP activation.

## Current verified state

- Supabase project: `astrion-business-assistant` (`jrkcehrkgqxueveklpsw`).
- Project status: `ACTIVE_HEALTHY`.
- Organization plan: Free.
- PostgreSQL: 17.12.
- Live migration ledger: 30 rows.
- Repository migration directory on main: 35 SQL files (30 exact live-ledger migrations plus five explicitly repository-only migrations).
- DMP migration `20261228140000_dmp_dual_mission_sprints.sql` is present on
  main and is not recorded as applied in the live ledger.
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

The live ledger contains 30 rows. Main now has the repository migration
directory one-to-one by canonical version and name after PR #482. Exact SQL-body SHA-256
fingerprints for all 30 database statements are pinned in
`evo/code-agent/dmp-live-migration-manifest.json`, and the strict regression
test verifies every file byte-for-byte.

### Historical migration files recovered

All seven previously missing live migration files were found on the existing
`feat/evo-durable-recovery` branch (source branch head
`f279a310e0b2219831cae44d4486bee5c23e4b30`) and restored byte-for-byte to main
through PR #482. Their source blob SHAs were verified before copying:

| Live version | Recovered repository file | Source blob SHA |
|---|---|---|
| 20261225150308 | `20261225150308_evo_command_lease_heartbeat.sql` | `ffa98c735ebb03e70b79ab270b58ba079baca5d6` |
| 20261225150310 | `20261225150310_evo_engineering_task_leases.sql` | `5a330c539e2bea3262bf1cf6f7284373924d7193` |
| 20261225150313 | `20261225150313_evo_hosted_engineering_task_read.sql` | `c6895df9c0250d9f5f19c180864461f112dfa354` |
| 20261225150314 | `20261225150314_evo_hosted_engineering_task_read_constraint.sql` | `a599cf08d776ca5488854a4d23cec44826ba3f59` |
| 20261225150508 | `20261225150508_evo_retire_legacy_codespace_write_commands.sql` | `ef1138a19a0f5ed7c26440df0bad93d1ad918440` |
| 20261225150509 | `20261225150509_evo_authorized_event_worker_wake.sql` | `657573659a44ebc20c7a6dbb3afc942a53ddbbf7` |
| 20261225150511 | `20261225150511_evo_disable_implicit_codespace_start.sql` | `f342e40c524e7bb6b191c10c4be63e84d8a90597` |

The live ledger now has no migration *names* absent from the repository. A
read-only comparison of each restored file against its corresponding live
`statements` array confirms all seven restored SQL bodies match exactly
(including content length), not merely by name.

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
  `20261227130917_evo_racing_dispatch_queue_constraint.sql` contains the same
  contradiction despite its terminal-only comment. The staged DMP migration first marks any queued/running legacy
  write/test rows failed, then removes both commands from the active constraint
  array and owner enqueue RPC while preserving the separate terminal-state
  clause so existing terminal audit rows remain readable.
- The live `evo_enqueue_workspace_command(text,jsonb)` function currently
  **does contain an implicit `codespaces_start` insert** for certain ordinary
  commands. This contradicts the intended effect of
  `20261225150511_evo_disable_implicit_codespace_start.sql`.
- The later repository migration
  `20261226195737_evo_hosted_racing_dispatch.sql` and the byte-identical
  `20261227130913_evo_hosted_racing_dispatch.sql` both contain the same implicit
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

These checks establish the live queue regressions that the staged DMP
migration repairs. PR #482 completed the source-control filename and SQL-body
reconciliation; its strict hash and inventory tests passed in CI. This did not
apply any migration to production.

### Recovered migration-ledger parity — PR #482

A read-only export of the 30 live ledger rows is recorded in
`evo/code-agent/dmp-live-migration-manifest.json`, including each version,
name, SHA-256 and byte length. PR #482 restored the exact canonical SQL files and is merged to main.

- All **30/30** live version/name pairs have a matching repository file.
- All **30/30** SQL bodies pass SHA-256 and byte-length comparison.
- The migration directory contains exactly **35 SQL files**: 30 live ledger
  migrations and five repository-only migrations.
- The two Racing dispatch ledger entries remain separate versioned files with
  byte-identical SQL bodies. The isolated PostgreSQL fixture replays both in a
  clean restore and passes.
- The five repository-only migrations are:
  `202612210001_evo_created_by_index.sql`,
  `20261228120000_evo_hosted_research_command.sql`,
  `20261228140000_dmp_dual_mission_sprints.sql`, and
  `20261228150000_dmp_hosted_command_lane.sql`.

A separate read-only catalog check found a live tenant-RPC permission defect:
the `private` schema ACL grants USAGE only to postgres and service_role;
authenticated has no schema USAGE. The invoker-rights `public.create_tenant`
wrapper calls `private.create_tenant_internal`, so authenticated tenant
creation fails with permission denied. The staged forward-only migration
`20261229100000_restore_authenticated_private_schema_usage.sql` restores
USAGE to authenticated without granting direct table privileges. A regression
test confirms anon still has no schema USAGE and authenticated still cannot
SELECT from private tables. This migration is not applied to production.

The DMP migrations and this tenant-RPC repair remain staged and unapplied.
PR #482 changes repository files only; it does not edit the production
migration ledger, replay a production migration, or change production
schema/data. This resolves the source-control migration parity gate, but
production activation still requires
an independent encrypted off-site backup and isolated restore, live hosted
multi-worker/restart proof, and explicit owner approval.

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

1. Preserve the now-recovered 30/30 live migration files and their SHA-256
   manifest; do not edit the production migration ledger.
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

This is a name-based candidate map only. The live migration ledger also
retains a `statements` array for each row; those stored statements can be
compared directly with repository migration contents. The repository
timestamps are not safe substitutes for the live versions.

### Duplicate racing row: exact SQL provenance recovered

A read-only catalog inspection showed that
`supabase_migrations.schema_migrations` contains `version`, `name`,
`statements`, `created_by`, `idempotency_key`, and `rollback` columns.
The `statements` field is an array, so the stored applied SQL can be
investigated without changing the ledger.

For the three racing rows, the stored SQL establishes:

- `20261226195737 / evo_hosted_racing_dispatch` contains the hosted-racing
  controller/enqueue function migration.
- `20261227130913 / evo_hosted_racing_dispatch` contains an identical
  statements array to `20261226195737`. The statements match the repository
  file `20261226195000_evo_hosted_racing_dispatch.sql`.
- `20261227130917 / evo_racing_dispatch_queue_constraint` contains the
  queue-constraint SQL from PR #285. Its stored statement matches the
  repository file `20261227131000_evo_racing_dispatch_queue_constraint.sql`
  and merge commit `631aa44a972e46d61e86ca4ccca674ad22520287`.

This resolves the previous hypothesis: PR #285 corresponds to the
`20261227130917` queue-constraint row, not the duplicate
`20261227130913` hosted-racing row. The latter is a second ledger application
of the same hosted-racing SQL body already recorded at
`20261226195737`.

Both hosted-racing statement arrays include the implicit
`codespaces_start` insertion in `evo_enqueue_workspace_command`. This
provides direct provenance for the later live regression: the same migration
body was recorded again under the later version. The ledger fields show
`created_by` as the same account for both rows and `idempotency_key` as null;
they do not explain why the migration was applied twice or identify the
operator workflow that caused the duplicate.

Do not delete, rename, collapse, or rewrite either ledger row. Preserve both
entries as evidence and treat the duplicate application as a historical
fact. No production mutation is required to resolve the SQL identity.

### Reconciliation rule

For each candidate pair above, preserve the stored-statement comparison and
record any remaining file-content drift. The duplicate racing row's SQL
identity is resolved; only the reason for its second application remains
unknown. Do not change migration filenames, rewrite ledger metadata, replay
SQL, or apply DMP merely to make the counts line up.


## Revalidation — exact live ledger and current PR head (2026-12-28)

A fresh read-only `list_migrations` call confirms the live ledger contains exactly
30 rows. The two racing entries are distinct rows:

- `20261226195737 / evo_hosted_racing_dispatch`
- `20261227130913 / evo_hosted_racing_dispatch`
- `20261227130917 / evo_racing_dispatch_queue_constraint`

This resolves a transcription inconsistency in earlier notes: the queue-constraint
row is `20261227130917`, not `20261227130913`. The duplicate row's SQL identity
is now resolved by inspecting the ledger's stored statement array, described
below.

The Git commit `631aa44a972e46d61e86ca4ccca674ad22520287` (created
`2026-12-27T13:09:09Z`) adds the current repository file
`20261227131000_evo_racing_dispatch_queue_constraint.sql`. Its exact SQL is
stored in the live ledger row `20261227130917 / evo_racing_dispatch_queue_constraint`.
The separate row `20261227130913 / evo_hosted_racing_dispatch` stores the
same SQL statements as the earlier `20261226195737 / evo_hosted_racing_dispatch`
row, matching the repository file
`20261226195000_evo_hosted_racing_dispatch.sql`. This confirms that the
hosted-racing migration body was recorded twice under two versions; it is not
the PR #285 queue-constraint migration.

At this historical revalidation point, PR head
`3dab97c7d038e2d4f8a6beecf2c10135e8d3d72c` had all five GitHub Actions
workflows completed successfully: DMP runtime, hosted repository operations,
remote worker, browser agent, and ASTRION quality checks. Later branch
verification is recorded in the final section below.

No production SQL, migration ledger, backup destination, secret, repository
variable, activation gate, merge, or deployment was changed by this
revalidation.


## Racing migration provenance — exact ledger statement comparison (2026-12-28)

The earlier timing-based PR #285 hypothesis has been superseded by a direct
read-only comparison against `supabase_migrations.schema_migrations.statements`.
The duplicate `20261227130913 / evo_hosted_racing_dispatch` row stores the
same SQL statements as `20261226195737 / evo_hosted_racing_dispatch`, matching
`20261226195000_evo_hosted_racing_dispatch.sql`. The PR #285 migration body
is instead stored in `20261227130917 / evo_racing_dispatch_queue_constraint`,
matching `20261227131000_evo_racing_dispatch_queue_constraint.sql`.

This identifies the exact SQL body for each racing ledger row. It proves the
hosted-racing migration was recorded twice, but not why the second application
occurred. Preserve all three rows; do not rewrite migration metadata.


## Stored-statement reconciliation — 2026-12-28

The live Supabase migration ledger was queried read-only for its stored
`statements` arrays. Each of the 14 shared name pairs with differing version
prefixes was compared against its current repository migration file. Thirteen
rows match the stored applied SQL after accounting for comments and/or a
terminal newline. Separately, all seven restored live-only files match their
stored applied SQL exactly. No ledger version or name was changed.

The sole partial match is:

- Live row: `20261223224328 / evo_engineering_task_store`.
- Repository file: `20261223220500_evo_engineering_task_store.sql`.
- The live `statements[1]` value is an exact 9,536-character prefix of the
  current 11,171-character repository file. The repository file contains an
  additional 1,635-character SQL section after the applied statement.
- The appended section begins with a comment about aligning authenticated
  command polling with the complete owner queue. It is not present in the
  stored statements for version `20261223224328`. Its function body is not
  the current live definition: the live function also admits
  `browser_health` and `engineering_task_read`, which are present in the
  later `20261225150313 / evo_hosted_engineering_task_read` migration
  statements. The appended function is an intermediate revision superseded by
  later work. Its exact Git commits and chronology are documented in the
  provenance subsection below. Do not replay that suffix.

The Git history resolves the remaining file-content drift, while the
hosted-racing function regression remains a separate live-schema issue. The
14 version-prefix differences themselves are not a reason to rewrite or
replay migrations. Preserve the production ledger unchanged.

### Engineering-task-store suffix provenance recovered from Git history

A read-only Git history inspection resolves the 1,635-character suffix mismatch:

- Commit `619756b71dfca01e54ec98836a775f3bee61968e`, created
  `2026-12-23T22:34:00Z`, originally added
  `20261223220500_evo_engineering_task_store.sql` with 211 lines.
- The live ledger records that migration as
  `20261223224328 / evo_engineering_task_store`, after the original file
  creation.
- Commit `7c5350caf5d3af2b12ea52f4e0924b71cf19ea96`, created
  `2026-12-23T23:57:38Z`, modified the already-existing migration file and
  appended the exact 45-line `public.evo_get_workspace_command(uuid)`
  definition and its grants. Its commit message is
  `fix(evo): allow owners to retrieve all engineering command results`.
- The commit explains the change: the earlier owner queue exposed only six
  original workspace commands, so newer engineering and Codespaces commands
  could be enqueued but owners could not read their completion results.
- The appended function is an intermediate version. A later applied migration,
  `20261225150313 / evo_hosted_engineering_task_read`, replaces it with the
  expanded current function that also supports `browser_health` and
  `engineering_task_read`.

The chronology and exact Git patch establish why the repository file differs
from the SQL stored at migration application: an applied migration file was
edited later instead of introducing a new forward-only migration. The suffix
must **not** be replayed as a migration. Preserve the historical file and
ledger unchanged; any future cleanup must use a separate reviewed migration
or an explicitly documented archival reconciliation, never rewrite the live
ledger.


## Branch verification — 2026-12-28

The last full five-workflow verification was on code-bearing head
`89a42b281c907fd33eb0165508ea7ec01dee2e31`; all five workflows passed.
Subsequent commits only updated this readiness record with recovered
migration provenance and verification history; no runtime code or production
state changed. The documentation-only revisions triggered the quality,
browser-agent, and hosted repository workflows, while the DMP-runtime and
remote-worker workflows are path-filtered and did not rerun for documentation
changes.

PR #458 remains open and draft. No production migration, backup, restore,
secret or repository-variable change, hosted activation, merge, or deployment
was performed.


## Latest full workflow verification — 2026-12-28

A fresh GitHub Actions query for PR head
`577aaffc7b0ed1d98e5321a8c883e3b0182efd7d` confirms all five workflows
completed successfully on that exact head:

- ASTRION DMP runtime tests: 81 passed, 0 failed.
- ASTRION quality checks: all jobs passed, including tenant-isolation
  PostgreSQL tests and privileged-workflow policy lint.
- E.V.O. Browser Agent Tests: passed.
- E.V.O. Remote Worker Tests: passed.
- E.V.O. Hosted Repository Operations: passed; the report-generation and
  artifact-upload steps were skipped by the workflow's conditions.

This latest run supersedes the earlier note that only three workflows reran
for documentation-only commits. The PR remains open and draft. These CI
results do not demonstrate a production backup/restore, applied migration,
hosted DMP activation, or a real persistent dual-mission cycle. All release
gates and explicit owner-approval requirements remain unchanged.

## Durable GUARDIAN completion receipts — 2026-12-28

On DMP runtime head
`63e635beebe499f4f8ed68299c8a2af2e9865bf0`, all five GitHub Actions
workflows passed: DMP runtime/recovery **86/86 tests, 0 failures**
(run `52336767004`), ASTRION quality checks (`52336766982`), E.V.O.
Browser Agent (`52336766962`), Remote Worker (`52336767060`), and Hosted
Repository Operations (`52336767041`).

The runtime now:
- Persists the task-bound GUARDIAN receipt in the completed task snapshot.
- Retrieves the referenced audit record by SHA-256 hash and verifies the
  record's sprint, task, mission track, evidence/source hashes, policy version
  and append-only chain.
- Revalidates every persisted completion receipt before a worker resumes or
  claims more tasks in that sprint.
- Rejects tampered receipts and does not rerun already completed Mission A
  work when a worker is recreated; the regression resumes unfinished Mission B.

This is a code-level restart/recovery test against the durable audit-store
contract. It is **not** a live Supabase process restart, a multi-worker hosted
cycle, a production backup/restore, or hosted DMP activation. The migration and
independent backup/restore gates remain open; no production state was changed.

## Safe partial operating mode — available before hosted activation

The DMP runtime remains disabled until its database migration and independent
backup/restore gates are verified. Until then, the founder-facing operating
protocol can be used manually without claiming that a persistent DMP worker is
running:

1. Record each founder request as Mission A and keep it the primary deliverable.
2. Select Mission B work only from the live, implemented E.V.O. capability; do
   not schedule documented-only agents as runnable workers.
3. Perform Mission B only when it does not delay Mission A or require a
   production mutation, paid dependency, or unapproved external action.
4. Keep code changes as reviewed proposals. Existing E.V.O. approval gates
   remain mandatory before applying changes.
5. Record evidence and blockers in the task/PR record. Mark work complete only
   when the relevant tests and independent GUARDIAN checks pass.
6. Treat this as an assistant-led/manual fallback: it has no durable DMP sprint
   queue, no autonomous restart recovery, and no continuous background worker.
   Do not report it as hosted DMP activation.

This fallback makes the two-track discipline usable immediately while the
persistent runtime remains safely staged. It does not change production data,
schema, secrets, repository variables, or activation gates.

## Fair recovery scheduling — 2026-12-28

The DMP worker now selects active sprints in owner-rotating passes within the bounded candidate window returned by the store (up to 50 oldest active rows). It preserves oldest-first order within each owner and selects one sprint per owner before selecting a second sprint for any owner. Rows whose requested owner does not match the persisted snapshot owner are excluded. This reduces single-owner monopolization within each retrieved batch; it does not claim global fairness beyond the store's 50-row candidate window.

The new regression verifies the owner rotation order and rejects cross-owner rows. DMP runtime workflow #310 (52341122028) passed 87/87 tests, 0 failures, including the existing durable GUARDIAN receipt recovery and the new owner-rotation regression. Exact code-bearing head: 65c771c2c7d2fe79ba7ce626bd79b898eaf40b8c.

This remains code-level verification. It does not demonstrate a live multi-tenant Supabase cycle, independent backup/restore, migration application, or hosted DMP activation. Production gates remain false and unchanged.


## Live gate recheck and Supabase security findings — 2026-12-28

A fresh read-only recheck was performed after the founder authorized continued DMP completion:

- Supabase project `astrion-business-assistant` remains `ACTIVE_HEALTHY` on PostgreSQL 17.12.
- The live migration ledger still contains exactly 30 rows. Neither staged DMP migration is applied.
- PR #458 remains open, draft, and unmerged. Its current head is `2a208fc67c37d4a9396da85c64f5b46bc415b9a0`; all five associated workflows completed successfully, including DMP runtime run #312.
- Supabase security checks report one Auth warning (leaked-password protection disabled) and four warnings for exposed `SECURITY DEFINER` RPCs callable by authenticated users.
- Read-only inspection of all four live function definitions confirms explicit `auth.uid()` authentication, owner-membership checks, and caller/request ownership filters before returning task/command data or authorizing a worker wake. These are intentional authenticated owner-facing RPC boundaries, but the linter warnings remain visible and should not be represented as resolved. Their fixed `search_path` settings were also confirmed.
- The live `evo_enqueue_workspace_command` still contains the historical implicit `codespaces_start` insertion for certain ordinary commands, and the live wake authorization allowlist does not yet include DMP commands. The staged hosted-command-lane migration in this PR corrects those boundaries, but it remains unapplied. This is a confirmed live blocker, not a deployed fix.
- Leaked-password protection remains disabled; it was not changed as part of DMP work.

No database rows, schema, migration ledger, Auth settings, secrets, repository variables, activation gates, or deployments were changed during this recheck. Backup/restore and migration-history release gates remain in force.


### Storage-object inventory — 2026-12-28

A read-only query of `storage.buckets` returned zero buckets. The current project therefore has no Storage buckets or Storage objects to include in the present backup inventory. The recovery procedure must still include a fresh bucket/object inventory at backup time and separately export object bytes if any buckets are created before then.


A final catalog probe also confirms `private.evo_dmp_sprints`, `private.evo_dmp_guardian_audit_records`, and `public.evo_create_dmp_sprint(jsonb)` do not exist in production. This independently corroborates that the staged DMP schema has not been applied.


## Latest DMP code verification and migration-contract coverage — 2026-12-28

- Redirect-hardening code head `58c7332804743db7cfd0c68f40a7b6b11c3a70b3` passed DMP runtime workflow #316 (run `52342035988`): **88 tests passed, 0 failed**. This includes the terminal redirect-rejection regression.
- Added a new staged-migration security contract test covering private/RLS-enabled DMP tables, revoked direct access for API and service roles, fixed-search-path service-role-only persistence RPCs, and routing of DMP commands to the hosted controller rather than the Codespace worker.
- Added this contract test to the DMP workflow's push and pull-request path filters and test command. Latest branch head after adding this test and workflow wiring: `0f21d66a34a18d884d7eac18e549aaf0e3a42ccd`.
- No workflow run has yet been returned for the new migration-contract test head. Its assertions are therefore pending CI verification; the 88/88 result above does not include this newly added test.
- The new contract test is static SQL policy validation. It is not a substitute for applying the migrations to an isolated PostgreSQL/Supabase test database and exercising the RPCs under real roles.
- Fresh Supabase security advisor results still report four authenticated-callable SECURITY DEFINER RPC warnings and leaked-password protection disabled. The warnings are not cleared by the staged DMP SQL tests; no Auth or production function grants were changed.


## Isolated DMP migration and role integration — 2026-12-28

- Added `evo/code-agent/dmp-migration-postgres.integration.sql` and a dedicated PostgreSQL 17 service job to the DMP workflow. The test applies both staged DMP migrations to a clean ephemeral database, then exercises sprint creation/read/update with compare-and-swap rejection, durable GUARDIAN audit append/read, table/RPC privilege boundaries, authenticated-role denial, and separation of Codespace versus hosted-controller command claiming.
- DMP runtime workflow #340 (run `52343813046`) passed on branch head `8bf80a5692cecec73e57a60ef1808e65e8a7ce00`: **91/91 runtime tests, 0 failures**, and the new isolated PostgreSQL migration/role integration job passed.
- ASTRION quality checks #1853 (run `52343813124`) passed, including tenant-isolation PostgreSQL tests and privileged-workflow policy lint. E.V.O. Hosted Repository Operations #119 (run `52343813186`) passed.
- E.V.O. Browser Agent #1530 and Remote Worker #1241 were still running at the time of this record; do not mark the five-workflow suite fully green until both complete.
- This verifies the staged SQL against an ephemeral PostgreSQL 17 database, not the live Supabase project. The live DMP migrations remain unapplied. Independent encrypted off-site backup and isolated restore, live migration-history reconciliation, hosted multi-worker execution/restart recovery, and activation gate verification remain outstanding. No production schema/data, secrets, variables, gates, merge, or deployment were changed.


### Full five-workflow verification completed

The remaining checks subsequently completed successfully on code head
`8bf80a5692cecec73e57a60ef1808e65e8a7ce00`:

- E.V.O. Browser Agent #1530 (run `52343813201`): passed.
- E.V.O. Remote Worker #1241 (run `52343813136`): passed.

Together with DMP runtime #340, ASTRION quality checks #1853, and Hosted
Repository Operations #119, all five associated workflows are green on that
code-bearing head. The DMP workflow includes both 91/91 deterministic runtime
tests and the successful isolated PostgreSQL 17 migration/role integration.
Subsequent changes only update this readiness record and PR metadata.


## Real-role PostgreSQL integration hardening — 2026-12-28

- Strengthened `evo/code-agent/dmp-migration-postgres.integration.sql` so positive DMP persistence operations execute after an actual `SET ROLE service_role`, not only with a simulated JWT role claim.
- Owner command enqueue now executes after `SET ROLE authenticated` with a real owner membership fixture and owner JWT claims. The hosted-controller and Codespace-claim separation checks then execute as `service_role`.
- The authenticated denial test also runs under the actual `authenticated` database role. Direct table/RPC privilege assertions remain explicit.
- Added `docs/operations/DMP-independent-backup-restore-runbook.md` with Supabase-aware CLI export, encryption, independent destination, checksum/read-back, isolated restore, and validation requirements. This is a procedure only: no credentials, destination, backup, or restore were configured or executed.
- Commit `b35040ebac8165bf42d3b5079f57ad94233dd0b9` contains the role-faithful integration test. The current GitHub connector query has not yet returned a workflow run for this commit; its new real-role test changes are **pending CI**, not verified.
- Production remains unchanged: staged migrations unapplied, activation gates false/unset, no merge or deployment. Independent backup/restore and hosted multi-worker/restart evidence remain release blockers.

- Follow-up commit `16648984cc5533e4bb38ac536a0bb45c352181d9` adds real-`authenticated`-role checks for owner-bound hosted wake authorization and rejection of an unknown/unowned command ID. This code is also pending a fresh CI run.


## Final real-role integration verification — 2026-12-28

The role-faithful migration integration changes are now verified on PR head
`a0a1e90dbe2a1d23ab0e18073c804dda8f88b148`:

- DMP runtime workflow #348 (run `52344750808`): both jobs passed. The deterministic runtime/recovery suite passed, and the PostgreSQL 17 job successfully applied both staged DMP migrations and exercised the positive persistence path as `service_role`, owner enqueue and hosted wake authorization as `authenticated`, hosted controller claim as `service_role`, Codespace-lane exclusion, and authenticated denial of service-only persistence RPCs.
- ASTRION quality checks #1859 (run `52344750747`): all jobs passed, including PostgreSQL tenant isolation and privileged-workflow policy lint.
- E.V.O. Browser Agent #1536 (run `52344750780`): passed.
- E.V.O. Remote Worker #1247 (run `52344750884`): passed.
- E.V.O. Hosted Repository Operations #125 (run `52344750819`): passed; report generation and artifact upload were skipped by workflow conditions.

All five associated workflows completed successfully on the current PR head. This is strong isolated CI evidence for the staged SQL and role boundaries. It is not a live production migration, backup/restore, hosted multi-worker cycle, or process restart test.

The independent backup/restore runbook is now in
`docs/operations/DMP-independent-backup-restore-runbook.md`. No export,
encryption, off-site upload, or isolated restore has been executed because the
owner-designated independent destination, production dump access, and
separately stored encryption/recovery material are not configured.

A fresh read-only check still confirms the production project is
`ACTIVE_HEALTHY`, PostgreSQL 17.12, with exactly 30 migration-ledger rows.
Neither staged DMP migration is applied. PR #458 remains open, draft, and
unmerged. No production data/schema, secrets, repository variables, activation
gates, or deployment were changed.


## Backup runbook scope review — 2026-12-28

The independent backup/restore runbook was cross-checked against current
Supabase CLI and restore documentation. It now uses the current `--remote`
connection-string form, exports the `supabase_migrations` schema/data
separately for isolated history reconstruction, excludes documented
vector-storage tables from the data dump, and explicitly separates Auth,
managed-schema customizations, Storage object bytes, project configuration,
and Vault/pgsodium root-key recovery from ordinary SQL exports.

This was a documentation-only correction. No database export, encryption,
off-site upload, or restore was executed. The last full five-workflow
verification remains the successful code-bearing PR head
`a0a1e90dbe2a1d23ab0e18073c804dda8f88b148`; subsequent commits update
documentation only. Production DMP migrations remain unapplied and all
activation gates remain unchanged.


## Final real-role integration verification — 2026-12-28 18:26 UTC+1

- DMP runtime workflow #342 (run `52344114841`) passed on the latest recorded DMP branch head `8acfb00cf93b9f0d3138d6fbb0387758ee2017ad`.
- Deterministic DMP runtime/recovery suite: **91 passed, 0 failed**.
- The isolated PostgreSQL 17 integration job passed, applying both staged DMP migrations and exercising the positive persistence path under actual `SET ROLE service_role`, owner enqueue and hosted-wake authorization under actual `SET ROLE authenticated`, service-only RPC denial, and Codespace-versus-hosted-controller command routing.
- All five associated workflows passed on that head: DMP runtime, ASTRION quality checks, E.V.O. Browser Agent, E.V.O. Remote Worker, and E.V.O. Hosted Repository Operations.
- A fresh read-only Supabase check confirms project `astrion-business-assistant` remains `ACTIVE_HEALTHY` on PostgreSQL 17.12 and the live migration ledger still contains 30 rows. Neither staged DMP migration appears in the live ledger.
- This proves isolated migration/role integration and code-level recovery only. It does not prove an independent encrypted backup/restore, live hosted multi-worker cycle, or production restart recovery. Production schema and activation flags remain unchanged; DMP remains disabled.


## Adversarial persistence and audit integration — 2026-12-28 17:40 UTC+1

- DMP runtime workflow #356 (run `52349641793`) passed after extending the isolated PostgreSQL 17 integration fixture.
- Deterministic DMP runtime/recovery suite: **91 passed, 0 failed**.
- PostgreSQL 17 now verifies that owner identity, both mission identities, and prior sprint events cannot be rewritten; stale GUARDIAN audit heads are rejected; a valid subsequent audit append remains ordered and readable.
- Both real-role PostgreSQL integration and runtime/recovery jobs passed on the DMP test commit `797dd154ab66e737a27d29d7f565d8fd1e456518`.
- These are isolated CI checks only. Live Supabase remains unchanged; staged migrations remain unapplied. Independent encrypted backup plus isolated restore and live hosted multi-worker/restart verification remain mandatory activation blockers.


## Non-owner authorization regression — 2026-12-28

- DMP runtime workflow #357 (run `52349994698`) passed: **91/91 deterministic runtime tests, 0 failures**, and the isolated PostgreSQL 17 migration/role integration job passed.
- Added real-role negative tests proving an authenticated user without owner membership cannot enqueue DMP work or authorize a hosted worker wake for another owner's command.
- This extends isolated role coverage only; production schema remains unchanged and DMP stays disabled pending independent encrypted backup/restore and live hosted multi-worker/restart evidence.


## Encrypted backup/restore rehearsal — 2026-12-28

- DMP runtime workflow #369 (run `52351019208`) passed: **91/91 deterministic runtime tests, 0 failures**, PostgreSQL 17 migration/real-role integration, and encrypted backup/restore rehearsal.
- The rehearsal generated an ephemeral age identity, created a PostgreSQL 17 custom-format dump, encrypted it, verified the ciphertext SHA-256, restored into a separate database, and checked sprint, GUARDIAN audit, owner-command records and RPC privilege boundaries. Verified restore: 1 sprint, 2 GUARDIAN records, 1 owner command.
- The rehearsal runs only against an isolated CI database and ephemeral key. It is **not** an independent off-site production backup and does not satisfy the live backup gate.
- Production remains unchanged; DMP migrations remain unapplied. Independent encrypted off-site backup/restore and live hosted multi-worker/restart proof remain required before activation.


## E.V.O. SENTRY and continuous-worker integration — 2026-12-28

Mission A engineering work on code-bearing head `08a57fd084eee40509269100680c3285badd76d3`:

- Added `evo/security/agent-sentry.mjs`, a deterministic watchdog for worker heartbeat freshness, cycle duration, restart storms, active-lease capacity, persistent-store verification, GUARDIAN availability, owner-approval pauses, and zero-worker states.
- Integrated SENTRY restart decisions into `evo/browser-agent/worker-supervisor.mjs`, which is launched by `.devcontainer/start-evo.sh`. It uses bounded exponential backoff, stops after eight consecutive failed cycles or immediately on missing required configuration (exit code 2), and resets the failure count after a successful cycle.
- The existing multi-provider AI coordinator and autonomous code-proposal/repair pipeline remain integrated under E.V.O.; the runtime registry now explicitly advertises multi-provider coordination, bounded autonomous code proposals, and SENTRY-supervised continuous-worker capability.
- SENTRY is an oversight subsystem, not a falsely promoted independent agent role. E.V.O. remains the only implemented/runnable ASTRION agent; documented-only roles remain non-runnable. Model votes and SENTRY never grant owner approval or execution authority.

Verification on code-bearing head `08a57fd084eee40509269100680c3285badd76d3`:

- DMP deterministic runtime/recovery: **99/99 tests passed, 0 failures** (run `52359425644`).
- PostgreSQL 17 staged-migration and real-role integration passed, including encrypted isolated backup/restore rehearsal (same run `52359425644`).
- All five associated workflows passed: DMP runtime `52359425644`, ASTRION quality `52359425618`, E.V.O. Browser Agent `52359426295`, E.V.O. Remote Worker `52359425773`, and Hosted Repository Operations `52359425675`.
- Browser workflow also validated `.devcontainer/start-evo.sh`, syntax-checked the supervisor, and passed the policy/proxy/server/browser smoke-test suite.

These results verify branch code and isolated CI only. They do not establish a 24/7 process: the Codespaces supervisor exists only while its Codespace is running, and the hosted Actions controller remains ephemeral and best-effort.

Mission B production activation remains blocked by the existing release gates: no independent encrypted off-site production backup and isolated restore, no live hosted multi-worker/process-restart recovery demonstration, and CI verification of the newly recovered exact migration manifest is still pending. The two staged DMP migrations remain unapplied; all activation flags remain false/unset. PR #458 remains draft/unmerged. No production schema/data, secrets, repository variables, or deployment state were changed.


## Fresh Supabase advisor and RPC review — 2026-12-28

Read-only advisor and catalog inspection of the live PostgreSQL 17 project found:

- Four public `SECURITY DEFINER` RPCs are executable by `authenticated`:
  `evo_authorize_hosted_worker_wake`, `evo_enqueue_workspace_command`,
  `evo_get_owner_engineering_task`, and `evo_get_workspace_command`.
  Their current ACLs show `postgres` and `authenticated`, not `PUBLIC` or
  `anon`. Function bodies require `auth.uid()` and owner membership; task and
  command reads are additionally bound to `requested_by = auth.uid()`. The
  advisor still reports these as warnings and they remain an explicit security
  review item before activation. No grants or function definitions were changed.
- Supabase Auth leaked-password protection is disabled. This is a project Auth
  setting, not a SQL migration; it was not changed.
- Five private tables have RLS enabled without policies. Direct table privileges
  are revoked from `PUBLIC`, `anon`, `authenticated`, and (for DMP tables)
  `service_role`; no broad policies were added.
- Performance advisor reports two unindexed foreign keys and four unused
  indexes. These are recorded for separate review; no indexes were changed.

The live `evo_enqueue_workspace_command` body still has the implicit
`codespaces_start` insertion and does not accept the DMP queue commands.
The staged `20261228150000_dmp_hosted_command_lane.sql` removes that implicit
startup, retires new `workspace_apply`/`workspace_test` submissions, restores
the passive `browser_health` Codespace lane, and routes DMP commands only to
the hosted controller. The expanded PostgreSQL integration test now exercises
those boundaries, including non-owner rejection and no automatic replay of an
expired DMP command.

No live settings, grants, schema, data, migrations, or activation flags were
changed during this inspection.


## Independent GUARDIAN process and SENTRY heartbeat — 2026-12-28

- DMP completion review now runs in a separately spawned Node.js child process (dmp-guardian-worker.mjs), with a private IPC request/receipt channel. The parent supervisor generates a fresh 192-bit nonce for each E.V.O. worker instance; the child heartbeat binds its PID, parent PID, nonce, policy version, timestamp, and successful audit-RPC probe.
- SENTRY accepts the Guardian heartbeat only when the nonce and parent/child process identities match, the process is alive, the timestamp is fresh and non-future, the policy version matches, and the audit store has passed its health probe. Missing/stale/forged telemetry fails closed. The Guardian child exits when its parent disappears and is stopped during normal worker shutdown.
- The hosted DMP bridge now requires an explicitly injected independent Guardian reviewer for both founder and Mission B tasks, including recovery batches. The previous same-process review fallback was removed; a worker or bridge without the independent reviewer cannot run or certify completion.
- Latest DMP CI on PR head 75b1156b1165476f75a5d56a13c869a7ab69143a: **128/128 deterministic tests passed**, PostgreSQL 17 staged-migration/real-role integration passed, and encrypted isolated backup/restore rehearsal passed (1 sprint, 2 Guardian records, 1 owner command). All five associated workflows passed: DMP runtime, ASTRION quality, E.V.O. Browser Agent, E.V.O. Remote Worker, and Hosted Repository Operations.
- These are branch/CI results only. The child-process heartbeat is covered by deterministic verifier tests and syntax/worker integration checks; the actual hosted child process has not yet been demonstrated against the live Supabase project.

Production activation remains blocked: DMP migrations are staged and unapplied; independent encrypted off-site production backup/restore and live hosted multi-worker/process-restart recovery evidence are absent; Supabase advisor/Auth review items remain open; all activation gates remain false/unset. PR #458 remains draft/unmerged. No production schema/data, secrets, repository variables, Auth settings, merge or deployment changed.


## Independent GUARDIAN child-process lifecycle verification — 2026-12-28

- Added a real Node.js child-process integration harness for the independent GUARDIAN supervisor boundary. CI now spawns a separate OS process, verifies the nonce/PID/parent-PID/policy/audit-probe heartbeat, sends a review over private IPC, receives the task-bound test receipt, shuts the child down, and verifies SENTRY detects an abruptly killed child.
- The test worker is an isolated fixture; it does not connect to production Supabase or claim a live production audit-store verification. Production GUARDIAN still performs the real audit-RPC probe and uses the same process protocol.
- Exact DMP code-bearing head 1ca4acc410eb16ce9a51bf27d7708b2c4125eb30 passed **130/130 deterministic tests, 0 failures**; PostgreSQL 17 staged-migration/real-role integration and encrypted isolated backup/restore rehearsal passed. All five associated workflows passed: DMP runtime, ASTRION quality, E.V.O. Browser Agent, E.V.O. Remote Worker, and Hosted Repository Operations.
- The latest isolated restore again verified 1 sprint, 2 GUARDIAN records and 1 owner command. This is not an independent encrypted off-site production backup.

Production activation remains blocked: DMP migrations are staged and unapplied; no independent encrypted off-site production backup/restore or live hosted multi-worker/process-restart recovery demonstration exists; Supabase advisor/Auth review items remain open; all activation gates remain false/unset. PR #458 remains draft/unmerged. No production schema/data, secrets, repository variables, Auth settings, merge or deployment changed.


## Latest DMP branch verification — 2026-12-28 19:43 UTC

Verified on PR #458 code-bearing head `eacc721dbcf56052d693721c930d9cc6bee6b4d1`:

- DMP deterministic runtime and recovery: **130/130 tests passed, 0 failed** (workflow run `52371243716`).
- PostgreSQL 17 staged migration and real-role/routing integration: passed. The run applied the staged migrations only to its disposable CI database and exercised the command-lane boundaries.
- Encrypted backup checksum and isolated PostgreSQL restore rehearsal: passed; restored fixture contained 1 sprint, 2 GUARDIAN records and 1 owner command.
- ASTRION quality, E.V.O. Browser Agent, E.V.O. Remote Worker and Hosted Repository Operations workflows also passed on this head.

These results strengthen branch/CI confidence only. They do not satisfy the live production backup or restore gate, and do not authorize applying migrations to the live Supabase project. The independent off-site encrypted production backup, live hosted multi-worker/process-restart recovery, Supabase advisor/Auth review, and owner-approved migration/activation sequence remain outstanding. All production activation flags remain false/unset; PR #458 remains draft and unmerged. No production changes were made.
