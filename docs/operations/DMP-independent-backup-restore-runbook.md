# DMP independent backup and restore runbook

Status: **procedure staged; no backup or restore has been executed**.

This runbook is a release gate for the production DMP migrations and hosted activation. It is deliberately separate from GitHub source control and Supabase-managed backups.

## Why this gate exists

The ASTRION Supabase project is on the Free plan, which does not include scheduled daily database backups. A repository copy of SQL migrations is not a backup of live data. A backup is not verified until it has been decrypted and restored into an isolated PostgreSQL/Supabase environment and checked.

Official Supabase guidance:
- [Database backups](https://supabase.com/docs/guides/platform/backups)
- [Restore a Platform Project to Self-Hosted](https://supabase.com/docs/guides/self-hosting/restore-from-platform)
- [Supabase CLI db dump](https://supabase.com/docs/reference/cli/supabase-db-dump)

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
   supabase db dump --db-url "$ASTRION_PRODUCTION_DB_URL" -f roles.sql --role-only
   supabase db dump --db-url "$ASTRION_PRODUCTION_DB_URL" -f schema.sql
   supabase db dump --db-url "$ASTRION_PRODUCTION_DB_URL" -f data.sql --use-copy --data-only
   ```
   The data export contains highly sensitive Auth data, including password hashes, MFA secrets, and active refresh tokens. Protect it as production credentials.
3. Encrypt each dump before it leaves the trusted machine. With age installed, use passphrase mode:
   ```sh
   age -p -o roles.sql.age roles.sql
   age -p -o schema.sql.age schema.sql
   age -p -o data.sql.age data.sql
   ```
   Enter the passphrase interactively. Never place it in a command argument or shell history. Store the passphrase/recovery method separately from the backup destination.
4. Create SHA-256 checksums for the encrypted files and a manifest containing snapshot time, project reference, PostgreSQL version, CLI version, file sizes, checksums, and the inventories from step 1. The manifest must not contain secrets.
5. Upload only encrypted files and the non-secret manifest to the owner-designated independent destination. Confirm the uploaded object sizes and checksums by reading them back. Keep a second independently accessible copy if the destination supports it.
6. Verify encryption by decrypting copies into a restricted temporary directory, comparing checksums, then securely removing temporary plaintext. Do not mark the backup gate passed yet; restore verification is still required.

## Isolated restore and validation

1. Create a disposable local Supabase stack or isolated PostgreSQL 17 target. It must have no production network route or production credentials.
2. Download the encrypted backup from the independent destination. Verify its SHA-256 checksums before decryption.
3. Decrypt into a restricted temporary directory. Never commit or upload plaintext.
4. Restore roles, schema, and data into the isolated target using Supabase's documented restore procedure and a single transaction where supported. Do not copy Supabase-managed internal schema definitions over the target's managed Auth/Storage services.
5. Validate at minimum:
   - Required application schemas, tables, views, indexes, functions, triggers, and RLS policies exist.
   - Row counts and selected known records match the source snapshot manifest.
   - Extensions and grants/default privileges match the source where applicable.
   - Auth user counts and representative account metadata match without exposing secrets.
   - Storage metadata is present; separately exported object bytes are restored and readable if the inventory was non-empty.
   - Edge Functions, Auth providers, SMTP, scheduled jobs, and Vault-dependent integrations are separately accounted for and can be redeployed/reconfigured.
   - Application smoke tests pass against the isolated environment.
6. Record restore target/version, UTC completion time, checksums, validation results, errors, and operator identity in a non-secret verification receipt.
7. Securely remove temporary plaintext and disposable restore data after evidence has been retained. Keep encrypted recovery copies and their separately stored passphrase according to the owner's retention policy.

## DMP release gate

The backup gate may be marked verified only when all of the following evidence exists:

- [ ] Fresh source inventory and migration-ledger snapshot.
- [ ] Roles, schema, and data exports completed without errors.
- [ ] Encryption completed; independent destination upload/read-back verified.
- [ ] Checksums verified after read-back and decryption.
- [ ] Isolated restore completed without unresolved errors.
- [ ] Schema, row-count, Auth, extension, RLS/grant, and application checks passed.
- [ ] Storage objects and non-database configuration are accounted for.
- [ ] A durable, non-secret restore verification receipt is recorded.

Until every box is evidenced, `ASTRION_DMP_BACKUP_VERIFIED` must remain unset/false. Passing this gate alone does not authorize migration or activation: live migration-history reconciliation, hosted multi-worker/restart proof, and explicit owner approval remain separate requirements.
