#!/usr/bin/env bash
set -euo pipefail
: "${PGHOST:?PGHOST is required}"
: "${PGUSER:?PGUSER is required}"
: "${PGDATABASE:?PGDATABASE is required}"

pg_container="$(docker ps --filter ancestor=postgres:17 -q | head -n 1)"
[[ -n "$pg_container" ]] || { echo "PostgreSQL 17 service container was not found." >&2; exit 1; }

restore_db="astrion_dmp_restore_test"
workdir="$(mktemp -d)"
key_file="$workdir/backup-identity.txt"
dump_file="$workdir/database.dump"
encrypted_file="$workdir/database.dump.age"
trap 'docker exec "$pg_container" dropdb -U "$PGUSER" --if-exists "$restore_db" >/dev/null 2>&1 || true; rm -rf "$workdir"' EXIT
umask 077

# Exercise the same encrypted dump/restore primitives required by the production
# runbook, but only against the isolated PostgreSQL CI fixture.
age-keygen -o "$key_file" >/dev/null 2>&1
recipient="$(age-keygen -y "$key_file")"
# Use the PostgreSQL 17 service image's own tools to avoid client/server major-version drift.
docker exec "$pg_container" pg_dump -U "$PGUSER" --format=custom --no-owner "$PGDATABASE" > "$dump_file"
age --encrypt --recipient "$recipient" --output "$encrypted_file" "$dump_file"
sha256sum "$encrypted_file" > "$encrypted_file.sha256"
(cd "$workdir" && sha256sum -c database.dump.age.sha256)
head -c 20 "$encrypted_file" | grep -a -q "age-encryption.org"

docker exec "$pg_container" dropdb -U "$PGUSER" --if-exists "$restore_db"
docker exec "$pg_container" createdb -U "$PGUSER" "$restore_db"
age --decrypt --identity "$key_file" "$encrypted_file" |
  docker exec -i "$pg_container" pg_restore -U "$PGUSER" --no-owner --exit-on-error --dbname "$restore_db"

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
