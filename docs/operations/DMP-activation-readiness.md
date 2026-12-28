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
- Repository migration directory on this branch: 24 SQL files (23 on main plus
  the proposed DMP migration).
- DMP migration `20261228140000_dmp_dual_mission_sprints.sql` is present in
  this branch and is not recorded as applied in the live ledger.
- Hosted DMP remains disabled. No environment flags were changed.

## Migration reconciliation findings

The live ledger and repository files cannot currently be reconciled by a
one-to-one filename/version match.

### Live ledger entries without a corresponding repository migration file

| Live version | Live migration name |
|---|---|
| 20261225150308 | evo_command_lease_heartbeat |
| 20261225150310 | evo_engineering_task_leases |
| 20261225150313 | evo_hosted_engineering_task_read |
| 20261225150314 | evo_hosted_engineering_task_read_constraint |
| 20261225150508 | evo_retire_legacy_codespace_write_commands |
| 20261225150509 | evo_authorized_event_worker_wake |
| 20261225150511 | evo_disable_implicit_codespace_start |

The live ledger also contains two rows named `evo_hosted_racing_dispatch`
(versions `20261226195737` and `20261227130913`), but the repository has
only one file with that migration name. The second ledger entry therefore
has no distinct matching migration file.

### Repository migration files not recorded as applied in the live ledger

| Repository file | Status |
|---|---|
| `202612210001_evo_created_by_index.sql` | Not present by name in live ledger |
| `20261228140000_dmp_dual_mission_sprints.sql` | Proposed DMP migration; not applied |

### Shared migration names with different version identifiers

Several shared names have a different version prefix between the live ledger
and repository filenames. Examples include `initial_tenant_core`,
`security_hardening`, `evo_supervised_browser_commands`,
`evo_github_readonly_commands`, `evo_engineering_task_store`,
`evo_hosted_agent_command_lane`, and
`evo_persistent_browser_command_lane`.

Do not repair this by editing `supabase_migrations.schema_migrations`,
deleting ledger rows, replaying migrations, or applying DMP. First recover the
historical SQL for each live-only migration, compare it to the actual live
schema, and build a reviewed reconciliation map. Preserve the current live
ledger as evidence.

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

1. Recover missing historical migration SQL and reconcile all live/repository
   migration identities.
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
those four SQL function allowlists so owner-enqueued DMP commands are claimed
only by the hosted controller and never by the Codespace worker. A deterministic
test checks all four SQL boundaries. This is branch-only code: it has not been
applied to Supabase. The migration-ledger and backup/restore release gates still
block any production application.
