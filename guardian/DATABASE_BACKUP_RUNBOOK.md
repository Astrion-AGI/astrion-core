# E.V.O. Guardian — Supabase Database Backup Runbook

**Status:** procedure designed; no database export or restore has been performed.  
**Project:** `astrion-business-assistant` (`jrkcehrkgqxueveklpsw`), PostgreSQL 17.12, `eu-west-1`.  
**Plan:** Supabase Free.  
**Security classification:** custom application data dumps may contain personal/customer information and must be protected. Supabase CLI dumps exclude managed Auth and Storage schemas; they do not include Auth password hashes, MFA secrets or active refresh tokens.

## 1. Latest verified position — 2026-12-28

This section supersedes older inventory counts elsewhere in the historical runbook.

- Supabase organization plan: Free. Automatic daily Supabase database backups are not included on this plan.
- Supabase project status: `ACTIVE_HEALTHY`; PostgreSQL 17.12.
- The connected Supabase integration exposes metadata, SQL and migration operations, but no database dump/download operation.
- No database password or connection string was retrieved. No dump, encrypted archive, off-site backup or restore drill has been performed.
- Live `supabase_migrations.schema_migrations` ledger: **30 rows**.
- Repository `supabase/migrations` on `feat/dmp-runtime-foundation`: **24 SQL files** (23 on `main`, plus the proposed DMP migration).
- Seven live ledger names have no matching repository migration file: `evo_command_lease_heartbeat`, `evo_engineering_task_leases`, `evo_hosted_engineering_task_read`, `evo_hosted_engineering_task_read_constraint`, `evo_retire_legacy_codespace_write_commands`, `evo_authorized_event_worker_wake`, and `evo_disable_implicit_codespace_start`.
- Live ledger also contains two `evo_hosted_racing_dispatch` entries (versions `20261226195737` and `20261227130913`), while the repository has one corresponding migration file.
- Three repository migration names are not present in the live ledger: `evo_created_by_index`, `dmp_dual_mission_sprints`, and `dmp_hosted_command_lane`. The two DMP migrations are proposed and intentionally unapplied.
- Multiple shared migration names have differing version prefixes between the live ledger and repository filenames. The exact mapping is documented in `docs/operations/DMP-activation-readiness.md`.
- Read-only catalog inventory: 4 public application tables (all 4 RLS-enabled), 5 private tables (all 5 RLS-enabled), 27 Auth tables (16 RLS-enabled), 10 Storage tables (all 10 RLS-enabled), 2 Realtime tables, 1 Vault table, and 1 migration-ledger table.
- Storage inventory at check time: **0 buckets** and **0 Storage object metadata rows**. Recheck immediately before backup; this is not a guarantee that Storage will remain empty.
- The repository's migration files are a schema-rebuild aid, not a backup of live rows, Auth data or Storage objects.

## 2. Preconditions — do not bypass

**Migration-ledger warning:** do not run `supabase db push`, migration repair, reapply migrations, delete ledger rows, or manually rewrite `supabase_migrations.schema_migrations` to force parity. First recover the historical SQL for every live-only migration, compare it with the actual live schema, and create a reviewed mapping. Preserve the live ledger as evidence.

Before exporting:

1. Confirm whether any real personal/customer data has been introduced. If so, complete privacy, lawful-basis, retention and access review first.
2. Obtain an owner-controlled database connection string through the Supabase Dashboard's **Connect** panel. Never paste it into ChatGPT, a GitHub issue, source code, workflow logs or this document.
3. Use a controlled runner with the Supabase CLI and Docker available. The CLI runs `pg_dump` in a Postgres container; Android/Termux is not an assumed viable export environment.
4. Choose an encryption design before running a dump. Preferred: age public-key encryption to a public recipient key, with the matching private identity stored offline under founder control. Never store the private identity in GitHub, Supabase or the same Dropbox account as the backup.
5. Approve the destination, retention period, access permissions and any cost before uploading.
6. Use a dedicated, least-privilege connection if supported; do not reuse a publishable/anon key as a database password.

## 3. Export procedure (operator-run, not yet automated)

Install a current Supabase CLI and Docker on a trusted runner. Supply the connection string as a protected environment variable named `SUPABASE_DB_URL`; do not echo it or put it in command arguments that are recorded in shell history.

Create separate logical exports:

```sh
supabase db dump --remote="$SUPABASE_DB_URL" -f roles.sql --role-only
supabase db dump --remote="$SUPABASE_DB_URL" -f schema.sql
supabase db dump --remote="$SUPABASE_DB_URL" -f data.sql --use-copy --data-only -x storage.buckets_vectors -x storage.vector_indexes -x storage.buckets_analytics
```

The schema dump is for custom project schemas and definitions; the CLI excludes Supabase-managed schemas and extension schemas by default. These dumps do **not** back up Auth users, password hashes, MFA factors, identities or refresh tokens, and they do not back up Storage object bytes. The custom application data dump may still contain personal or customer information; classify and protect it accordingly. This is a database-schema/custom-data backup, not a complete Supabase project backup.

Auth recovery must be designed separately using supported Supabase Auth/admin export or user re-invitation/recovery procedures; do not attempt to dump and restore managed `auth` schema internals wholesale. Password hashes, MFA secrets and refresh-token state are not included in this CLI dump. Recreate Auth provider configuration and project-specific secrets separately. Storage object bytes require a separate Storage export; the current inventory has no buckets or objects, but recheck immediately before any real backup.

## 4. Integrity and encryption

1. Create a manifest containing filenames, byte sizes, UTC timestamp, project ref, PostgreSQL version, CLI version and SHA-256 hashes. Do not include credentials or row contents.
2. Package the export files and manifest.
3. Encrypt the package with the approved public-key recipient before any remote upload.
4. Verify the encrypted file's hash and retain the manifest separately from the archive.
5. Confirm that the private decryption identity is recoverable offline. A public key alone cannot decrypt.
6. Upload only to the explicitly approved independent destination. GitHub Actions artifacts are temporary transport, not a durable independent backup.
7. Record destination, retention, access owner, hash and upload result in the asset register.

## 5. Restore drill — isolated target only

Do not restore over the current Supabase project.

1. Obtain an isolated PostgreSQL/Supabase target and confirm its cost, version and extension compatibility before provisioning.
2. Decrypt the archive in a controlled environment.
3. Verify all hashes before restore.
4. Restore roles and schema first, then restore data according to the current Supabase migration/restore guide. Review default privileges carefully; a fresh Supabase project may have broader defaults than the source.
5. Recreate required project configuration separately: Auth provider settings, JWT/API keys, Edge Functions, custom Auth/Storage policies/triggers, cron jobs and Vault secrets are not all represented by a generic database dump.
6. Never copy production JWT secrets or API keys blindly to a replacement project. Generate and configure new project-specific credentials.
7. Validate table/row counts, RLS, grants, functions, triggers, extensions and application tests.
8. Compare semantic checks and record measured restore time (RTO) and latest recoverable timestamp/data loss (RPO).
9. Do not cut over traffic or modify production DNS without separate explicit approval.

## 6. Failure and stop conditions

Stop without uploading if:
- the project contains real personal/customer data and privacy review is incomplete;
- the source connection cannot be verified as the intended project;
- the dump contains unexpected schemas or data;
- encryption or decryption-key recovery is untested;
- the destination is not independent or has unclear retention/access;
- any integrity check fails;
- restore validation fails.

Never solve a missing credential by retrieving, printing or exposing a stored secret through a connector. Never use the Supabase service-role API as a substitute for a full database backup.

## 7. Current completion state

| Control | State |
|---|---|
| Free-plan backup requirement researched | Verified |
| Live schema/migration metadata inventory | Refreshed 2026-12-28; 30 live ledger rows, 32 branch SQL files; seven historical files restored, duplicate/version discrepancies remain |
| Database connection method available to automation | Not available through connected Supabase tools; owner-controlled connection not provided to runner |
| Logical database export | Not performed |
| Encryption recipient and offline key recovery | Not configured |
| Independent destination | Not confirmed |
| Integrity verification of database export | Not performed |
| Isolated database restore | Not performed |
| Measured database RPO/RTO | Unknown |

## 8. Official references

- [Supabase Database Backups](https://supabase.com/docs/guides/platform/backups)
- [Supabase CLI: db dump](https://supabase.com/docs/reference/cli/supabase-db-dump)
- [Restore a Platform Project to Self-Hosted](https://supabase.com/docs/guides/self-hosting/restore-from-platform)
- [Migrating within Supabase](https://supabase.com/docs/guides/platform/migrating-within-supabase)
