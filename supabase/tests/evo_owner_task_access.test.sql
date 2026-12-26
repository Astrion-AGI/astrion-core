-- Owner-scoped E.V.O. engineering-task and command-result read tests.
-- Synthetic identities only. Run after all repository migrations in isolated PostgreSQL.
BEGIN;

INSERT INTO auth.users (
  id, aud, role, email, encrypted_password, email_confirmed_at,
  raw_app_meta_data, raw_user_meta_data, created_at, updated_at
) VALUES
  ('31111111-1111-4111-8111-111111111111', 'authenticated', 'authenticated',
   'evo-owner-a@example.invalid', '', now(), '{}'::jsonb, '{}'::jsonb, now(), now()),
  ('32222222-2222-4222-8222-222222222222', 'authenticated', 'authenticated',
   'evo-owner-b@example.invalid', '', now(), '{}'::jsonb, '{}'::jsonb, now(), now()),
  ('33333333-3333-4333-8333-333333333333', 'authenticated', 'authenticated',
   'evo-non-owner@example.invalid', '', now(), '{}'::jsonb, '{}'::jsonb, now(), now())
ON CONFLICT (id) DO NOTHING;

SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claim.sub', '31111111-1111-4111-8111-111111111111', true);
SELECT public.create_tenant('E.V.O. Owner Access A', 'en');
SELECT set_config('request.jwt.claim.sub', '32222222-2222-4222-8222-222222222222', true);
SELECT public.create_tenant('E.V.O. Owner Access B', 'en');
RESET ROLE;

-- Seed one owner-A task and a completed owner-A engineering command as postgres.
INSERT INTO private.evo_engineering_tasks (
  task_id, requested_by, repository, base_ref, state, revision, snapshot
) VALUES (
  'task-owner-read-001',
  '31111111-1111-4111-8111-111111111111',
  'Astrion-AGI/astrion-core',
  'main',
  'queued',
  0,
  jsonb_build_object(
    'taskId', 'task-owner-read-001',
    'requestedBy', '31111111-1111-4111-8111-111111111111',
    'repository', 'Astrion-AGI/astrion-core',
    'baseRef', 'main',
    'state', 'queued',
    'revision', 0,
    'events', jsonb_build_array(jsonb_build_object('revision', 0, 'to', 'queued'))
  )
);

-- Task history returns only metadata for the supplied owner and stays service-role-only.
SET LOCAL ROLE service_role;
SELECT set_config('request.jwt.claim.role', 'service_role', true);
DO $history$
DECLARE
  history jsonb;
BEGIN
  history := public.evo_list_engineering_tasks('31111111-1111-4111-8111-111111111111'::uuid, 50);
  IF jsonb_array_length(history) <> 1
     OR history->0->>'task_id' <> 'task-owner-read-001' THEN
    RAISE EXCEPTION 'Owner task history did not return the expected owner-scoped metadata.';
  END IF;
  IF history::text ILIKE '%snapshot%'
     OR history::text ILIKE '%approval%'
     OR history::text ILIKE '%credential%' THEN
    RAISE EXCEPTION 'Owner task history exposed a sensitive task field.';
  END IF;
  history := public.evo_list_engineering_tasks('32222222-2222-4222-8222-222222222222'::uuid, 50);
  IF jsonb_array_length(history) <> 0 THEN
    RAISE EXCEPTION 'Owner task history returned another owner''s records.';
  END IF;
END;
$history$;

-- Task identity fields cannot be rewritten through a later durable snapshot.
DO $snapshot_integrity$
DECLARE
  original jsonb;
  candidate jsonb;
  result jsonb;
  rejected boolean;
  updated_rows integer;
BEGIN
  original := jsonb_build_object(
    'taskId', 'task-owner-read-001',
    'requestedBy', '31111111-1111-4111-8111-111111111111',
    'repository', 'Astrion-AGI/astrion-core',
    'baseRef', 'main',
    'state', 'queued',
    'revision', 0,
    'events', jsonb_build_array(jsonb_build_object('revision', 0, 'to', 'queued'))
  );

  candidate := jsonb_set(original, '{requestedBy}',
    to_jsonb('32222222-2222-4222-8222-222222222222'::text));
  candidate := jsonb_set(candidate, '{revision}', '1'::jsonb);
  candidate := jsonb_set(candidate, '{state}', '"inspecting"'::jsonb);
  candidate := jsonb_set(candidate, '{events}',
    (original->'events') || jsonb_build_array(
      jsonb_build_object('revision', 1, 'from', 'queued', 'to', 'inspecting')));

  rejected := false;
  BEGIN
    PERFORM public.evo_update_engineering_task('task-owner-read-001', 0, candidate);
  EXCEPTION WHEN SQLSTATE '22023' THEN
    rejected := true;
  END;
  IF NOT rejected THEN
    RAISE EXCEPTION 'Task owner identity mutation was accepted.';
  END IF;

  candidate := jsonb_set(original, '{repository}', '"attacker/other-repo"'::jsonb);
  candidate := jsonb_set(candidate, '{revision}', '1'::jsonb);
  candidate := jsonb_set(candidate, '{state}', '"inspecting"'::jsonb);
  candidate := jsonb_set(candidate, '{events}',
    (original->'events') || jsonb_build_array(
      jsonb_build_object('revision', 1, 'from', 'queued', 'to', 'inspecting')));
  rejected := false;
  BEGIN
    PERFORM public.evo_update_engineering_task('task-owner-read-001', 0, candidate);
  EXCEPTION WHEN SQLSTATE '22023' THEN
    rejected := true;
  END;
  IF NOT rejected THEN
    RAISE EXCEPTION 'Task repository identity mutation was accepted.';
  END IF;

  candidate := jsonb_set(original, '{baseRef}', '"attacker-branch"'::jsonb);
  candidate := jsonb_set(candidate, '{revision}', '1'::jsonb);
  candidate := jsonb_set(candidate, '{state}', '"inspecting"'::jsonb);
  candidate := jsonb_set(candidate, '{events}',
    (original->'events') || jsonb_build_array(
      jsonb_build_object('revision', 1, 'from', 'queued', 'to', 'inspecting')));
  rejected := false;
  BEGIN
    PERFORM public.evo_update_engineering_task('task-owner-read-001', 0, candidate);
  EXCEPTION WHEN SQLSTATE '22023' THEN
    rejected := true;
  END;
  IF NOT rejected THEN
    RAISE EXCEPTION 'Task base-ref identity mutation was accepted.';
  END IF;

  candidate := jsonb_set(original, '{objective}', '"Replace the approved objective"'::jsonb);
  candidate := jsonb_set(candidate, '{revision}', '1'::jsonb);
  candidate := jsonb_set(candidate, '{state}', '"inspecting"'::jsonb);
  candidate := jsonb_set(candidate, '{events}',
    (original->'events') || jsonb_build_array(
      jsonb_build_object('revision', 1, 'from', 'queued', 'to', 'inspecting')));
  rejected := false;
  BEGIN
    PERFORM public.evo_update_engineering_task('task-owner-read-001', 0, candidate);
  EXCEPTION WHEN SQLSTATE '22023' THEN
    rejected := true;
  END;
  IF NOT rejected THEN
    RAISE EXCEPTION 'Task objective mutation was accepted.';
  END IF;

  -- Earlier event records cannot be rewritten while appending a valid next revision.
  candidate := jsonb_set(original, '{events,0,message}', '"rewritten history"'::jsonb);
  candidate := jsonb_set(candidate, '{revision}', '1'::jsonb);
  candidate := jsonb_set(candidate, '{state}', '"inspecting"'::jsonb);
  candidate := jsonb_set(candidate, '{events}',
    (candidate->'events') || jsonb_build_array(
      jsonb_build_object('revision', 1, 'from', 'queued', 'to', 'inspecting')));
  rejected := false;
  BEGIN
    PERFORM public.evo_update_engineering_task('task-owner-read-001', 0, candidate);
  EXCEPTION WHEN SQLSTATE '22023' THEN
    rejected := true;
  END;
  IF NOT rejected THEN
    RAISE EXCEPTION 'Task event history rewrite was accepted.';
  END IF;

  -- The database independently rejects skipped workflow states and forged event sources.
  candidate := jsonb_set(original, '{revision}', '1'::jsonb);
  candidate := jsonb_set(candidate, '{state}', '"ready_for_review"'::jsonb);
  candidate := jsonb_set(candidate, '{events}',
    (original->'events') || jsonb_build_array(
      jsonb_build_object('revision', 1, 'from', 'queued', 'to', 'ready_for_review')));
  rejected := false;
  BEGIN
    PERFORM public.evo_update_engineering_task('task-owner-read-001', 0, candidate);
  EXCEPTION WHEN SQLSTATE '22023' THEN
    rejected := true;
  END;
  IF NOT rejected THEN
    RAISE EXCEPTION 'Database accepted a skipped transition directly to owner review.';
  END IF;

  candidate := jsonb_set(original, '{revision}', '1'::jsonb);
  candidate := jsonb_set(candidate, '{state}', '"inspecting"'::jsonb);
  candidate := jsonb_set(candidate, '{events}',
    (original->'events') || jsonb_build_array(
      jsonb_build_object('revision', 1, 'from', 'planning', 'to', 'inspecting')));
  rejected := false;
  BEGIN
    PERFORM public.evo_update_engineering_task('task-owner-read-001', 0, candidate);
  EXCEPTION WHEN SQLSTATE '22023' THEN
    rejected := true;
  END;
  IF NOT rejected THEN
    RAISE EXCEPTION 'Database accepted an event with a forged source state.';
  END IF;

  -- The same transition succeeds when all immutable identity fields are preserved.
  candidate := jsonb_set(original, '{revision}', '1'::jsonb);
  candidate := jsonb_set(candidate, '{state}', '"inspecting"'::jsonb);
  candidate := jsonb_set(candidate, '{events}',
    (original->'events') || jsonb_build_array(
      jsonb_build_object('revision', 1, 'from', 'queued', 'to', 'inspecting')));
  result := public.evo_update_engineering_task('task-owner-read-001', 0, candidate);
  IF result->>'revision' <> '1'
     OR result->>'state' <> 'inspecting'
     OR result->'snapshot'->>'requestedBy' <> '31111111-1111-4111-8111-111111111111'
     OR result->'snapshot'->>'repository' <> 'Astrion-AGI/astrion-core'
     OR result->'snapshot'->>'baseRef' <> 'main' THEN
    RAISE EXCEPTION 'Valid task snapshot update did not preserve immutable identity.';
  END IF;

  original := result->'snapshot';
  candidate := jsonb_set(original, '{revision}', '2'::jsonb);
  candidate := jsonb_set(candidate, '{state}', '"planning"'::jsonb);
  candidate := jsonb_set(candidate, '{events}',
    (original->'events') || jsonb_build_array(
      jsonb_build_object('revision', 2, 'from', 'inspecting', 'to', 'planning')));
  result := public.evo_update_engineering_task('task-owner-read-001', 1, candidate);

  original := result->'snapshot';
  candidate := jsonb_set(original, '{proposal}', '{"objective":"synthetic approval proposal","files":[]}'::jsonb);
  candidate := jsonb_set(candidate, '{proposalHash}', to_jsonb(repeat('c', 64)));
  candidate := jsonb_set(candidate, '{revision}', '3'::jsonb);
  candidate := jsonb_set(candidate, '{state}', '"awaiting_approval"'::jsonb);
  candidate := jsonb_set(candidate, '{events}',
    (original->'events') || jsonb_build_array(
      jsonb_build_object('revision', 3, 'from', 'planning', 'to', 'awaiting_approval')));
  result := public.evo_update_engineering_task('task-owner-read-001', 2, candidate);

  -- Approval consumption and execution claim must be committed in one atomic revision.
  original := result->'snapshot';
  candidate := jsonb_set(original, '{approvals}',
    coalesce(original->'approvals', '[]'::jsonb) || jsonb_build_array(
      jsonb_build_object(
        'scope', 'exact-code-task',
        'approvedBy', '31111111-1111-4111-8111-111111111111',
        'taskHash', repeat('c', 64),
        'expiresAt', (extract(epoch FROM now()) * 1000 + 300000)::bigint,
        'at', now()::text,
        'consumed', true,
        'consumedAt', now()::text)));
  candidate := candidate || jsonb_build_object(
    'result', coalesce(candidate->'result', '{}'::jsonb) ||
      jsonb_build_object('executionClaim', jsonb_build_object(
        'id', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
        'leaseExpiresAt', (extract(epoch FROM now()) * 1000 + 600000)::bigint
      ))
  );
  candidate := jsonb_set(candidate, '{revision}', '4'::jsonb);
  candidate := jsonb_set(candidate, '{state}', '"executing"'::jsonb);
  candidate := jsonb_set(candidate, '{events}',
    (original->'events') || jsonb_build_array(
      jsonb_build_object('revision', 4, 'from', 'awaiting_approval', 'to', 'executing',
        'actor', '31111111-1111-4111-8111-111111111111')));
  result := public.evo_update_engineering_task('task-owner-read-001', 3, candidate);
  IF result->'snapshot'->'approvals'->0->>'consumed' <> 'true'
     OR result->'snapshot'->>'state' <> 'executing'
     OR result->>'revision' <> '4' THEN
    RAISE EXCEPTION 'Atomic approval consumption and execution claim were not persisted together.';
  END IF;

  -- A worker cannot renew an unexpired lease early, even with a new claim ID.
  original := result->'snapshot';
  candidate := jsonb_set(original, '{result,executionClaim,id}',
    to_jsonb('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb'::text));
  candidate := jsonb_set(candidate, '{result,executionClaim,leaseExpiresAt}',
    to_jsonb((extract(epoch FROM now()) * 1000 + 600000)::bigint));
  candidate := jsonb_set(candidate, '{revision}', '5'::jsonb);
  candidate := jsonb_set(candidate, '{events}',
    (original->'events') || jsonb_build_array(
      jsonb_build_object('revision', 5, 'from', 'executing', 'to', 'executing',
        'actor', 'evo-worker')));
  rejected := false;
  BEGIN
    PERFORM public.evo_update_engineering_task('task-owner-read-001', 4, candidate);
  EXCEPTION WHEN SQLSTATE '22023' THEN
    rejected := true;
  END;
  IF NOT rejected THEN
    RAISE EXCEPTION 'An unexpired execution lease was renewed early.';
  END IF;

  -- Simulate lease expiry in the authoritative row, then prove that exactly
  -- one fresh bounded claim can take over through the revision-checked RPC.
  -- Change the authoritative fixture as the migration-test superuser, then
  -- return to service_role for the RPC under test. This avoids coupling the
  -- test setup to service-role RLS/bypass configuration.
  RESET ROLE;
  UPDATE private.evo_engineering_tasks
  SET snapshot = snapshot || jsonb_build_object(
    'result', coalesce(snapshot->'result', '{}'::jsonb) ||
      jsonb_build_object('executionClaim',
        coalesce(snapshot->'result'->'executionClaim', '{}'::jsonb) ||
          jsonb_build_object('leaseExpiresAt',
            (extract(epoch FROM now()) * 1000 - 1000)::bigint)))
  WHERE task_id = 'task-owner-read-001';
  GET DIAGNOSTICS updated_rows = ROW_COUNT;
  IF updated_rows <> 1 THEN
    RAISE EXCEPTION 'Expired-claim test fixture could not update exactly one task row (updated %).', updated_rows;
  END IF;
  SET LOCAL ROLE service_role;
  SELECT snapshot INTO original
  FROM private.evo_engineering_tasks
  WHERE task_id = 'task-owner-read-001';

  IF original IS NULL OR jsonb_typeof(original) IS DISTINCT FROM 'object'
     OR jsonb_typeof(original->'events') IS DISTINCT FROM 'array'
     OR jsonb_typeof(original->'result'->'executionClaim') IS DISTINCT FROM 'object' THEN
    RAISE EXCEPTION 'Expired-claim test fixture lost its snapshot, event history, or execution claim.';
  END IF;
  candidate := original || jsonb_build_object(
    'result', jsonb_set(original->'result', '{executionClaim}', jsonb_build_object(
      'id', 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',
      'leaseExpiresAt', (extract(epoch FROM now()) * 1000 + 600000)::bigint)),
    'revision', 5,
    'events', (original->'events') || jsonb_build_array(
      jsonb_build_object('revision', 5, 'from', 'executing', 'to', 'executing',
        'actor', 'evo-worker')));
  result := public.evo_update_engineering_task('task-owner-read-001', 4, candidate);
  IF result->'snapshot'->'result'->'executionClaim'->>'id'
       <> 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb'
     OR result->>'revision' <> '5' THEN
    RAISE EXCEPTION 'An expired execution claim could not be safely replaced.';
  END IF;

  -- The former claimant cannot replace the new active claim after handover.
  original := result->'snapshot';
  candidate := jsonb_set(original, '{result,executionClaim,id}',
    to_jsonb('cccccccc-cccc-4ccc-8ccc-cccccccccccc'::text));
  candidate := jsonb_set(candidate, '{result,executionClaim,leaseExpiresAt}',
    to_jsonb((extract(epoch FROM now()) * 1000 + 600000)::bigint));
  candidate := jsonb_set(candidate, '{revision}', '6'::jsonb);
  candidate := jsonb_set(candidate, '{events}',
    (original->'events') || jsonb_build_array(
      jsonb_build_object('revision', 6, 'from', 'executing', 'to', 'executing',
        'actor', 'evo-worker')));
  rejected := false;
  BEGIN
    PERFORM public.evo_update_engineering_task('task-owner-read-001', 5, candidate);
  EXCEPTION WHEN SQLSTATE '22023' THEN
    rejected := true;
  END;
  IF NOT rejected THEN
    RAISE EXCEPTION 'A stale execution claimant replaced a newer active claim.';
  END IF;

  -- Once claimed, a second approval cannot be appended or the first approval rewritten.
  original := result->'snapshot';
  candidate := jsonb_set(original, '{approvals,0,approvedBy}',
    to_jsonb('32222222-2222-4222-8222-222222222222'::text));
  candidate := jsonb_set(candidate, '{revision}', '6'::jsonb);
  candidate := jsonb_set(candidate, '{events}',
    (original->'events') || jsonb_build_array(
      jsonb_build_object('revision', 6, 'from', 'executing', 'to', 'executing',
        'actor', '31111111-1111-4111-8111-111111111111')));
  rejected := false;
  BEGIN
    PERFORM public.evo_update_engineering_task('task-owner-read-001', 5, candidate);
  EXCEPTION WHEN SQLSTATE '22023' THEN
    rejected := true;
  END;
  IF NOT rejected THEN
    RAISE EXCEPTION 'A consumed approval owner mutation was accepted.';
  END IF;
END;
$snapshot_integrity$;
RESET ROLE;

-- A testing task is used to verify the service-role-only idempotent finalization enqueue.
INSERT INTO private.evo_engineering_tasks (
  task_id, requested_by, repository, base_ref, state, revision, snapshot
) VALUES (
  'task-finalize-queue-001',
  '31111111-1111-4111-8111-111111111111',
  'Astrion-AGI/astrion-core',
  'main',
  'testing',
  0,
  jsonb_build_object(
    'taskId', 'task-finalize-queue-001',
    'requestedBy', '31111111-1111-4111-8111-111111111111',
    'repository', 'Astrion-AGI/astrion-core',
    'baseRef', 'main',
    'state', 'testing',
    'revision', 0,
    'proposalHash', repeat('b', 64),
    'result', jsonb_build_object('commitSha', repeat('a', 40)),
    'events', jsonb_build_array(jsonb_build_object('revision', 0, 'to', 'testing'))
  )
);

SET LOCAL ROLE service_role;
SELECT set_config('request.jwt.claim.role', 'service_role', true);
DO $service_enqueue$
DECLARE
  first_id uuid;
  second_id uuid;
BEGIN
  first_id := public.evo_enqueue_engineering_finalize('task-finalize-queue-001');
  second_id := public.evo_enqueue_engineering_finalize('task-finalize-queue-001');
  IF first_id IS NULL OR second_id IS DISTINCT FROM first_id THEN
    RAISE EXCEPTION 'Internal finalization enqueue is not idempotent.';
  END IF;
  PERFORM set_config('test.internal_finalize_command_id', first_id::text, true);
END;
$service_enqueue$;
RESET ROLE;

SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claim.role', 'authenticated', true);
DO $owner_enqueue$
DECLARE
  command_id uuid;
BEGIN
  PERFORM set_config('request.jwt.claim.sub', '31111111-1111-4111-8111-111111111111', true);
  command_id := public.evo_enqueue_workspace_command(
    'engineering_task_create',
    jsonb_build_object(
      'taskId', 'task-owner-read-002',
      'objective', 'Synthetic owner-scoped result test',
      'repository', 'Astrion-AGI/astrion-core',
      'baseRef', 'main'
    )
  );
  PERFORM set_config('test.owner_a_command_id', command_id::text, true);
END;
$owner_enqueue$;

DO $history_limit_validation$
DECLARE
  rejected boolean;
BEGIN
  rejected := false;
  BEGIN
    PERFORM public.evo_enqueue_workspace_command(
      'engineering_task_list',
      '{"limit": 1.5}'::jsonb
    );
  EXCEPTION WHEN SQLSTATE '22023' THEN
    rejected := true;
  END;
  IF NOT rejected THEN
    RAISE EXCEPTION 'Fractional task-history limits must be rejected by the database queue boundary.';
  END IF;

  rejected := false;
  BEGIN
    PERFORM public.evo_enqueue_workspace_command(
      'engineering_task_list',
      '{"limit": 51}'::jsonb
    );
  EXCEPTION WHEN SQLSTATE '22023' THEN
    rejected := true;
  END;
  IF NOT rejected THEN
    RAISE EXCEPTION 'Out-of-range task-history limits must be rejected by the database queue boundary.';
  END IF;
END;
$history_limit_validation$;

DO $internal_finalize_enqueue$
DECLARE
  rejected boolean := false;
BEGIN
  rejected := false;
  BEGIN
    PERFORM public.evo_enqueue_workspace_command(
      'engineering_task_approve',
      jsonb_build_object(
        'taskId', 'task-finalize-queue-001',
        'taskHash', repeat('b', 64),
        'phase', 'finalize'
      )
    );
  EXCEPTION WHEN insufficient_privilege THEN
    rejected := true;
  END;
  IF NOT rejected THEN
    RAISE EXCEPTION 'Authenticated owners must not enqueue the internal CI-finalization phase.';
  END IF;

  -- Ordinary exact-hash owner approval remains available through the public lane.
  PERFORM public.evo_enqueue_workspace_command(
    'engineering_task_approve',
    jsonb_build_object(
      'taskId', 'task-owner-read-001',
      'taskHash', repeat('c', 64)
    )
  );
END;
$internal_finalize_enqueue$;
RESET ROLE;

DO $owner_complete$
DECLARE
  command_id uuid;
BEGIN
  command_id := current_setting('test.owner_a_command_id')::uuid;
  UPDATE private.evo_control_commands
  SET status = 'completed',
      completed_at = now(),
      result = jsonb_build_object('taskId', 'task-owner-read-002', 'revision', 0)
  WHERE id = command_id AND requested_by = '31111111-1111-4111-8111-111111111111';
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Synthetic engineering command could not be completed.';
  END IF;
END;
$owner_complete$;

SET LOCAL ROLE authenticated;

DO $$
DECLARE
  task_result jsonb;
  command_result jsonb;
  command_id uuid;
  rejected boolean := false;
BEGIN
  -- Owner A can read their own task and command result.
  PERFORM set_config('request.jwt.claim.sub', '31111111-1111-4111-8111-111111111111', true);
  task_result := public.evo_get_owner_engineering_task('task-owner-read-001');
  IF task_result->>'taskId' <> 'task-owner-read-001'
     OR task_result->>'requestedBy' <> '31111111-1111-4111-8111-111111111111' THEN
    RAISE EXCEPTION 'Owner A could not read their own engineering task.';
  END IF;
  command_id := current_setting('test.owner_a_command_id')::uuid;
  command_result := public.evo_get_workspace_command(command_id);
  IF command_result->>'status' <> 'completed'
     OR command_result->'result'->>'taskId' <> 'task-owner-read-002' THEN
    RAISE EXCEPTION 'Owner A could not read their own engineering command result.';
  END IF;
  command_id := current_setting('test.internal_finalize_command_id')::uuid;
  command_result := public.evo_get_workspace_command(command_id);
  IF command_result->>'command' <> 'engineering_task_approve'
     OR command_result->>'status' <> 'queued' THEN
    RAISE EXCEPTION 'Owner A could not read the automatically queued finalization command.';
  END IF;

  -- Owner B cannot read owner A's task or command, even knowing their IDs.
  PERFORM set_config('request.jwt.claim.sub', '32222222-2222-4222-8222-222222222222', true);
  IF public.evo_get_owner_engineering_task('task-owner-read-001') IS NOT NULL THEN
    RAISE EXCEPTION 'Cross-owner engineering task read was not denied.';
  END IF;
  IF public.evo_get_workspace_command(command_id) IS NOT NULL THEN
    RAISE EXCEPTION 'Cross-owner engineering command result read was not denied.';
  END IF;

  -- A signed-in user without an owner membership cannot call owner task reads.
  PERFORM set_config('request.jwt.claim.sub', '33333333-3333-4333-8333-333333333333', true);
  BEGIN
    PERFORM public.evo_get_owner_engineering_task('task-owner-read-001');
  EXCEPTION WHEN insufficient_privilege THEN
    rejected := true;
  END;
  IF NOT rejected THEN
    RAISE EXCEPTION 'A non-owner was allowed to use the owner task-read RPC.';
  END IF;

  -- Unauthenticated calls fail closed.
  PERFORM set_config('request.jwt.claim.sub', '', true);
  rejected := false;
  BEGIN
    PERFORM public.evo_get_owner_engineering_task('task-owner-read-001');
  EXCEPTION WHEN insufficient_privilege THEN
    rejected := true;
  END;
  IF NOT rejected THEN
    RAISE EXCEPTION 'Unauthenticated task read was not rejected.';
  END IF;
END;
$$;

RESET ROLE;

-- The private task table stays inaccessible to client roles.
DO $$
BEGIN
  IF has_table_privilege('anon', 'private.evo_engineering_tasks', 'SELECT')
     OR has_table_privilege('authenticated', 'private.evo_engineering_tasks', 'SELECT') THEN
    RAISE EXCEPTION 'Private engineering task table was exposed to client roles.';
  END IF;
  IF has_function_privilege('anon', 'public.evo_get_owner_engineering_task(text)', 'EXECUTE')
     OR NOT has_function_privilege('authenticated', 'public.evo_get_owner_engineering_task(text)', 'EXECUTE') THEN
    RAISE EXCEPTION 'Owner task-read RPC privileges are not correctly scoped.';
  END IF;
  IF has_function_privilege('anon', 'public.evo_get_workspace_command(uuid)', 'EXECUTE')
     OR NOT has_function_privilege('authenticated', 'public.evo_get_workspace_command(uuid)', 'EXECUTE') THEN
    RAISE EXCEPTION 'Owner command-result RPC privileges are not correctly scoped.';
  END IF;
  IF has_function_privilege('anon', 'public.evo_list_engineering_tasks(uuid, integer)', 'EXECUTE')
     OR has_function_privilege('authenticated', 'public.evo_list_engineering_tasks(uuid, integer)', 'EXECUTE')
     OR NOT has_function_privilege('service_role', 'public.evo_list_engineering_tasks(uuid, integer)', 'EXECUTE') THEN
    RAISE EXCEPTION 'Engineering task history RPC is not service-role-only.';
  END IF;
  IF has_function_privilege('anon', 'public.evo_enqueue_engineering_finalize(text)', 'EXECUTE')
     OR has_function_privilege('authenticated', 'public.evo_enqueue_engineering_finalize(text)', 'EXECUTE')
     OR NOT has_function_privilege('service_role', 'public.evo_enqueue_engineering_finalize(text)', 'EXECUTE') THEN
    RAISE EXCEPTION 'Internal CI finalization enqueue RPC is not service-role-only.';
  END IF;
  IF has_function_privilege('service_role', 'public.evo_complete_command(uuid, jsonb, text, boolean)', 'EXECUTE')
     OR has_function_privilege('service_role', 'public.evo_complete_command(uuid, jsonb, text)', 'EXECUTE')
     OR NOT has_function_privilege('service_role', 'public.evo_complete_command(uuid, uuid, jsonb, text, boolean)', 'EXECUTE') THEN
    RAISE EXCEPTION 'Queue completion RPCs do not enforce the service-role claim-token contract.';
  END IF;
END;
$$;

-- A reclaimed command rotates its fencing token; the expired worker cannot
-- complete it even if it later wakes up with the original command ID.
DO $seed_claim_fencing$
DECLARE
  seeded_id uuid;
BEGIN
  INSERT INTO private.evo_control_commands(command, payload, requested_by)
  VALUES (
    'engineering_task_get',
    jsonb_build_object('taskId', 'task-owner-read-001'),
    '31111111-1111-4111-8111-111111111111'
  )
  RETURNING id INTO seeded_id;
  PERFORM set_config('test.claim_fencing_command_id', seeded_id::text, true);
END;
$seed_claim_fencing$;

SELECT set_config('request.jwt.claim.role', 'service_role', true);
DO $claim_fencing$
DECLARE
  command_id uuid := current_setting('test.claim_fencing_command_id')::uuid;
  first_token uuid;
  second_token uuid;
  accepted boolean;
  final_status text;
BEGIN
  UPDATE private.evo_control_commands
  SET status = 'running',
      claimed_at = now(),
      lease_expires_at = now() + interval '2 minutes',
      attempt_count = 1
  WHERE id = command_id
  RETURNING claim_token INTO first_token;

  IF first_token IS NULL THEN
    RAISE EXCEPTION 'Initial queue claim did not receive a fencing token.';
  END IF;

  -- An expired token is rejected even before the recovery worker rotates it.
  UPDATE private.evo_control_commands
  SET lease_expires_at = now() - interval '1 second'
  WHERE id = command_id;
  accepted := public.evo_complete_command(
    command_id, first_token, '{"expired":true}'::jsonb, NULL, false
  );
  IF accepted THEN
    RAISE EXCEPTION 'An expired queue claimant completed its command.';
  END IF;

  -- Simulate expiry recovery, then a second worker claiming the same command.
  UPDATE private.evo_control_commands
  SET status = 'queued',
      lease_expires_at = NULL
  WHERE id = command_id;

  UPDATE private.evo_control_commands
  SET status = 'running',
      claimed_at = now(),
      lease_expires_at = now() + interval '2 minutes',
      attempt_count = 2
  WHERE id = command_id
  RETURNING claim_token INTO second_token;

  IF second_token IS NULL OR second_token = first_token THEN
    RAISE EXCEPTION 'Reclaimed command did not rotate its fencing token.';
  END IF;

  accepted := public.evo_complete_command(
    command_id, first_token, '{"stale":true}'::jsonb, NULL, false
  );
  IF accepted THEN
    RAISE EXCEPTION 'A stale worker completed a command after it was reclaimed.';
  END IF;

  SELECT status INTO final_status
  FROM private.evo_control_commands WHERE id = command_id;
  IF final_status <> 'running' THEN
    RAISE EXCEPTION 'Stale completion changed the active command state.';
  END IF;

  accepted := public.evo_complete_command(
    command_id, second_token, '{"fresh":true}'::jsonb, NULL, false
  );
  IF NOT accepted THEN
    RAISE EXCEPTION 'The current queue claimant could not complete its command.';
  END IF;

  SELECT status INTO final_status
  FROM private.evo_control_commands WHERE id = command_id;
  IF final_status <> 'completed' THEN
    RAISE EXCEPTION 'Current claim did not complete the queue command.';
  END IF;
END;
$claim_fencing$;
RESET ROLE;

ROLLBACK;
