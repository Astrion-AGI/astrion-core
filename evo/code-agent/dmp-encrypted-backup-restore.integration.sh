#!/usr/bin/env bash
set -euo pipefail
: "${PGHOST:?PGHOST is required}"
: "${PGUSER:?PGUSER is required}"
: "${PGDATABASE:?PGDATABASE is required}"

restore_db="astrion_dmp_restore_test"
workdir="$(mktemp -d)"
key_file="$workdir/backup-identity.txt"
dump_file="$workdir/database.dump"
encrypted_file="$workdir/database.dump.age"
trap 'dropdb --if-exists "$restore_db" >/dev/null 2>&1 || true; rm -rf "$workdir"' EXIT
umask 077

# Exercise the same encrypted dump/restore primitives required by the production
# runbook, but only against the isolated PostgreSQL CI fixture.
age-keygen -o "$key_file" >/dev/null 2>&1
recipient="$(age-keygen -y "$key_file")"
pg_dump --format=custom --no-owner --file="$dump_file" --dbname="$PGDATABASE"
age --encrypt --recipient "$recipient" --output "$encrypted_file" "$dump_file"
sha256sum "$encrypted_file" > "$encrypted_file.sha256"
(cd "$workdir" && sha256sum -c database.dump.age.sha256)
head -c 20 "$encrypted_file" | grep -a -q "age-encryption.org"

dropdb --if-exists "$restore_db"
createdb "$restore_db"
age --decrypt --identity "$key_file" "$encrypted_file" |
  pg_restore --no-owner --exit-on-error --dbname "$restore_db"

sprint_count="$(psql --dbname "$restore_db" --tuples-only --no-align --command "SELECT count(*) FROM private.evo_dmp_sprints")"
audit_count="$(psql --dbname "$restore_db" --tuples-only --no-align --command "SELECT count(*) FROM private.evo_dmp_guardian_audit_records")"
command_count="$(psql --dbname "$restore_db" --tuples-only --no-align --command "SELECT count(*) FROM private.evo_control_commands WHERE command = 'dmp_start'")"
service_rpc="$(psql --dbname "$restore_db" --tuples-only --no-align --command "SELECT has_function_privilege('service_role','public.evo_create_dmp_sprint(jsonb)','EXECUTE')")"
authenticated_rpc="$(psql --dbname "$restore_db" --tuples-only --no-align --command "SELECT has_function_privilege('authenticated','public.evo_create_dmp_sprint(jsonb)','EXECUTE')")"

[[ "$sprint_count" == "1" ]]
[[ "$audit_count" == "2" ]]
[[ "$command_count" == "1" ]]
[[ "$service_rpc" == "t" ]]
[[ "$authenticated_rpc" == "f" ]]

echo "Encrypted DMP backup checksum and isolated PostgreSQL restore passed (sprints=$sprint_count, guardian_records=$audit_count, owner_commands=$command_count)."
