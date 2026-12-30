# DMP independent backup and restore runbook

Status: **procedure staged; no backup or restore has been executed**.

This runbook is a release gate for the production DMP migrations and hosted activation. It is deliberately separate from GitHub source control and Supabase-managed backups.

## Why this gate exists

The ASTRION Supabase project is on the Free plan, which does not include scheduled daily database backups. A repository copy of SQL migrations is not a backup of live data. A backup is not verified until it has been decrypted and restored into an isolated PostgreSQL/Supabase environment and checked.

Official Supabase guidance (checked 2026-12-28):
- [Database backups](https://supabase.com/docs/guides/platform/backups)
- [Backup and restore using the CLI](https://supabase.com/docs/guides/platform/migrating-within-supabase/backup-restore)
- [Restore a Platform Project to Self-Hosted](https://supabase.com/docs/guides/self-hosting/restore-from-platform)
- [Supabase CLI db dump](https://supabase.com/docs/reference/cli/supabase-config)

The current CLI reference uses `--remote` (or `--remote=<connection-string>`);
the older `--db-url` flag is deprecated in CLI v3 and removed in v4. The
Supabase-aware dump excludes managed schemas such as `auth`, `storage`, and
extension-owned schemas by default. Treat Auth recovery, customizations to
managed schemas, project settings, and Storage object bytes as separate
recovery work; do not assume the three ordinary SQL dumps alone are a full
project backup.

## Hard safety rules

- Never write production connection strings, database passwords, service-role keys, JWT secrets, MFA material, or encryption passphrases into this repository, issue comments, CI logs, or chat.
- Do not put plaintext dumps in Git, Codespaces artifacts, or the same provider/account as the only backup copy.
- Do not run a restore against production. The target must be a disposable, isolated PostgreSQL 17 / Supabase environment.
- Do not apply staged DMP migrations or set activation gates during backup/restore verification.
- Stop on any dump, encryption, checksum, decryption, restore, or validation error. Preserve the original backup; do not overwrite it with a failed attempt.

## Required inputs (must be supplied/configured by the owner)

- Production database connection string with SSL enabled, obtained from Supabase Dashboard **Connect**.
- A trusted machine/runtime with Supabase CLI, Docker/container runtime, and PostgreSQL client tools.
- An owner-controlled encryption passphrase stored separately from the backup.
- An independent off-site destination outside Supabase and GitHub, with enough free capacity and an access/recovery method.
- An isolated restore target running a compatible PostgreSQL version (production currently uses PostgreSQL 17).

No destination, encryption key, or restore credential is configured by this procedure. Do not infer one.

## Backup procedure

1. Re-inventory the live project immediately before export:
   - Record project reference, PostgreSQL version, migration ledger, extensions, database size, and UTC snapshot time.
   - Inventory Storage buckets and objects. Export object bytes separately if any exist; a database dump contains Storage metadata, not the object bytes.
   - Inventory Edge Functions, Auth providers/settings, SMTP configuration, scheduled jobs, and Vault secrets. These are not all captured by a database dump and require separate, secure recovery records.
2. Use the Supabase CLI's Supabase-aware dump (not raw unrestricted `pg_dump`) to export roles, schema, and data:
   ```sh
   supabase db dump --remote="$ASTRION_PRODUCTION_DB_URL" -f roles.sql --role-only
   supabase db dump --remote="$ASTRION_PRODUCTION_DB_URL" -f schema.sql
   supabase db dump --remote="$ASTRION_PRODUCTION_DB_URL" -f data.sql --use-copy --data-only -x "storage.buckets_vectors" -x "storage.vector_indexes"
   supabase db dump --remote="$ASTRION_PRODUCTION_DB_URL" -f history_schema.sql --schema supabase_migrations
   supabase db dump --remote="$ASTRION_PRODUCTION_DB_URL" -f history_data.sql --use-copy --data-only --schema supabase_migrations
   ```
   Treat all exports as highly sensitive. Supabase's restore guidance warns that database data exports can contain password hashes, MFA factor secrets, and active refresh tokens. However, the ordinary Supabase-aware dump excludes managed schemas such as `auth` and `storage`; separately verify the supported Auth recovery path and any custom Auth/Storage schema objects instead of assuming those managed records were included. Protect every export as production credentials.
3. Encrypt each dump before it leaves the trusted machine. With age installed, use passphrase mode:
   ```sh
   age -p -o roles.sql.age roles.sql
   age -p -o schema.sql.age schema.sql
   age -p -o data.sql.age data.sql
   age -p -o history_schema.sql.age history_schema.sql
   age -p -o history_data.sql.age history_data.sql
   ```
   Enter the passphrase interactively. Never place it in a command argument or shell history. Store the passphrase/recovery method separately from the backup destination.
4. Create SHA-256 checksums for the encrypted files and a manifest containing snapshot time, project reference, PostgreSQL version, CLI version, file sizes, checksums, and the inventories from step 1. The manifest must not contain secrets.
5. Upload only encrypted files and the non-secret manifest to the owner-designated independent destination. Confirm the uploaded object sizes and checksums by reading them back. Keep a second independently accessible copy if the destination supports it.
6. Verify encryption by decrypting copies into a restricted temporary directory, comparing checksums, then securely removing temporary plaintext. Do not mark the backup gate passed yet; restore verification is still required.

## Isolated restore and validation

1. Create a disposable local Supabase stack or isolated PostgreSQL 17 target. It must have no production network route or production credentials.
2. Download the encrypted backup from the independent destination. Verify its SHA-256 checksums before decryption.
3. Decrypt into a restricted temporary directory. Never commit or upload plaintext.
4. Restore roles, schema, and data into the isolated target using Supabase's documented restore procedure and a single transaction where supported. Follow the documented default-privilege precautions before restore. Do not copy Supabase-managed internal schema definitions over the target's managed Auth/Storage services.
5. Restore migration history separately from `history_schema.sql` and `history_data.sql` only when recreating the original project's history in the isolated target; compare the restored ledger to the source snapshot. Never use this procedure to alter the live production ledger.
6. Validate at minimum:
   - Required application schemas, tables, views, indexes, functions, triggers, and RLS policies exist.
   - Row counts and selected known records match the source snapshot manifest.
   - Extensions and grants/default privileges match the source where applicable.
   - Auth user/MFA/provider recovery is verified through a documented supported Auth recovery path; do not assume managed Auth records are in the ordinary dump.
   - Storage metadata is present; separately exported object bytes are restored and readable if the inventory was non-empty.
   - Edge Functions, Auth providers, SMTP, scheduled jobs, Realtime settings, project settings, and Vault-dependent integrations are separately accounted for and can be redeployed/reconfigured.
   - If Vault or pgsodium is used, the encryption root key is recovered and handled as a separate critical secret. SQL dumps do not contain it; never overwrite a root key casually.
   - Application smoke tests pass against the isolated environment.
7. Record restore target/version, UTC completion time, checksums, validation results, errors, and operator identity in a non-secret verification receipt.
8. Securely remove temporary plaintext and disposable restore data after evidence has been retained. Keep encrypted recovery copies and their separately stored passphrase according to the owner's retention policy.

## DMP release gate

The backup gate may be marked verified only when all of the following evidence exists:

- [ ] Fresh source inventory and migration-ledger snapshot.
- [ ] Roles, schema, data, and migration-history exports completed without errors.
- [ ] Auth recovery path and managed-schema customizations are separately documented and verified.
- [ ] Encryption completed; independent destination upload/read-back verified.
- [ ] Checksums verified after read-back and decryption.
- [ ] Isolated restore completed without unresolved errors.
- [ ] Schema, row-count, Auth, extension, RLS/grant, and application checks passed.
- [ ] Storage objects and non-database configuration are accounted for.
- [ ] A durable, non-secret restore verification receipt is recorded.

Until every box is evidenced, `ASTRION_DMP_BACKUP_VERIFIED` must remain unset/false. Passing this gate alone does not authorize migration or activation. As of 2026-12-30, all 36 live migration statements have been recovered from the production migration ledger and are checked against byte length and SHA-256 in CI. Eight repository-only migrations remain staged and unapplied. These include both DMP migrations and a corrective command-allowlist migration that restores the hosted `research` and `dmp_*` commands accidentally omitted by a later constraint replacement. Production still has no DMP sprint or GUARDIAN audit tables. Live function inspection also found that the currently deployed enqueue RPC still contains legacy implicit `codespaces_start` insertion and that the live worker/wake allowlists omit hosted research and DMP routing. The staged corrective migration replaces those RPCs, restores the lane split, and removes implicit Codespaces wake; it has not been applied to production. The independent backup/restore gate remains false. Hosted multi-worker/restart proof and explicit owner approval are separate release requirements.


## CLI and recovery-scope correction — 2026-12-28

The runbook commands were aligned with current Supabase documentation:
`--remote="$ASTRION_PRODUCTION_DB_URL"` is used instead of deprecated
`--db-url`; the data dump excludes the documented vector-storage tables; and
the `supabase_migrations` schema/data are exported separately for isolated
history reconstruction. The runbook now explicitly treats Auth, Storage object
bytes, managed-schema customizations, project configuration, and Vault/pgsodium
root-key handling as separate recovery scopes. No export or restore was run
while making this documentation correction.
