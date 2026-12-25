#!/usr/bin/env bash
set -euo pipefail

container_id="${1:?PostgreSQL service container ID is required}"
task_a="task-concur-0001"
task_b="task-concur-0002"
lock_pid=""

psql_exec() {
  docker exec -i "$container_id" psql -U postgres -d postgres -v ON_ERROR_STOP=1 "$@"
}

cleanup() {
  if [[ -n "$lock_pid" ]]; then
    wait "$lock_pid" 2>/dev/null || true
  fi
  psql_exec <<'SQL' >/dev/null
DELETE FROM private.evo_engineering_task_lease_events
WHERE task_id IN ('task-concur-0001', 'task-concur-0002');
DELETE FROM private.evo_engineering_task_events
WHERE task_id IN ('task-concur-0001', 'task-concur-0002');
DELETE FROM private.evo_engineering_tasks
WHERE task_id IN ('task-concur-0001', 'task-concur-0002');
SQL
}
trap cleanup EXIT

psql_exec <<'SQL'
DELETE FROM private.evo_engineering_task_lease_events
WHERE task_id IN ('task-concur-0001', 'task-concur-0002');
DELETE FROM private.evo_engineering_task_events
WHERE task_id IN ('task-concur-0001', 'task-concur-0002');
DELETE FROM private.evo_engineering_tasks
WHERE task_id IN ('task-concur-0001', 'task-concur-0002');

INSERT INTO private.evo_engineering_tasks (
  task_id, requested_by, repository, base_ref, state, revision, snapshot,
  created_at, updated_at
) VALUES
(
  'task-concur-0001',
  '31111111-1111-4111-8111-111111111111',
  'Astrion-AGI/astrion-core',
  'feat/astrion-racing-foundation',
  'executing', 1,
  jsonb_build_object(
    'taskId','task-concur-0001','requestedBy','31111111-1111-4111-8111-111111111111',
    'repository','Astrion-AGI/astrion-core','baseRef','feat/astrion-racing-foundation',
    'state','executing','revision',1,
    'events',jsonb_build_array(jsonb_build_object('revision',1,'from','awaiting_approval','to','executing'))
  ),
  now() - interval '2 hours', now() - interval '2 hours'
),
(
  'task-concur-0002',
  '32222222-2222-4222-8222-222222222222',
  'Astrion-AGI/astrion-core',
  'feat/astrion-racing-foundation',
  'executing', 1,
  jsonb_build_object(
    'taskId','task-concur-0002','requestedBy','32222222-2222-4222-8222-222222222222',
    'repository','Astrion-AGI/astrion-core','baseRef','feat/astrion-racing-foundation',
    'state','executing','revision',1,
    'events',jsonb_build_array(jsonb_build_object('revision',1,'from','awaiting_approval','to','executing'))
  ),
  now() - interval '1 hour', now() - interval '1 hour'
);
SQL

# Hold the oldest candidate row lock in an independent PostgreSQL session.
docker exec -e PGAPPNAME=evo-claim-lock-test -i "$container_id" \
  psql -U postgres -d postgres -v ON_ERROR_STOP=1 <<'SQL' >/tmp/evo-claim-lock-test.log 2>&1 &
BEGIN;
SELECT task_id FROM private.evo_engineering_tasks
WHERE task_id = 'task-concur-0001'
FOR UPDATE;
SELECT pg_sleep(8);
COMMIT;
SQL
lock_pid="$!"

# Do not race the test against startup: wait until the lock-holder is inside pg_sleep.
ready="0"
for _ in $(seq 1 40); do
  ready="$(psql_exec -Atq -c "SELECT count(*) FROM pg_stat_activity WHERE application_name = 'evo-claim-lock-test' AND state = 'active' AND query LIKE 'SELECT pg_sleep%';" | tail -n 1 | tr -d '[:space:]')"
  if [[ "$ready" == "1" ]]; then break; fi
  sleep 0.2
done
if [[ "$ready" != "1" ]]; then
  cat /tmp/evo-claim-lock-test.log
  echo "Timed out waiting for the first worker's row lock." >&2
  exit 1
fi

# The competing claim must skip the locked oldest row and claim the second row.
claimed="$(psql_exec -Atq -c "SELECT set_config('request.jwt.claim.role','service_role',false); SELECT public.evo_claim_engineering_task('worker-b')->>'task_id';" | tail -n 1 | tr -d '[:space:]')"
if [[ "$claimed" != "$task_b" ]]; then
  echo "Expected SKIP LOCKED to claim $task_b while $task_a was locked; received '$claimed'." >&2
  exit 1
fi

echo "PostgreSQL concurrent claim test passed: worker B skipped the locked oldest task and claimed $task_b."
