-- Owner-scoped E.V.O. engineering-task and command-result read tests.
-- Synthetic identities only. Run after all repository migrations in isolated PostgreSQL.
BEGIN;

DO $private_schema_privileges$
BEGIN
  IF NOT has_schema_privilege('authenticated', 'private', 'USAGE') THEN
    RAISE EXCEPTION 'Authenticated tenant RPC callers need schema USAGE.';
  END IF;
  IF has_schema_privilege('anon', 'private', 'USAGE') THEN
    RAISE EXCEPTION 'Anonymous callers must not resolve the private schema.';
  END IF;
  IF has_table_privilege('authenticated', 'private.evo_engineering_tasks', 'SELECT')
     OR has_table_privilege('authenticated', 'private.evo_engineering_task_events', 'SELECT')
     OR has_table_privilege('authenticated', 'private.evo_control_commands', 'SELECT')
     OR has_table_privilege('authenticated', 'private.evo_control_command_events', 'SELECT') THEN
    RAISE EXCEPTION 'Schema USAGE must not grant direct access to private tables.';
  END IF;
  IF has_function_privilege('anon', 'private.create_tenant_internal(text,text)', 'EXECUTE')
     OR has_function_privilege('anon', 'private.is_tenant_member(uuid)', 'EXECUTE')
     OR NOT has_function_privilege('authenticated', 'private.create_tenant_internal(text,text)', 'EXECUTE')
     OR NOT has_function_privilege('authenticated', 'private.is_tenant_member(uuid)', 'EXECUTE') THEN
    RAISE EXCEPTION 'Private tenant helpers must remain explicitly scoped to authenticated users.';
  END IF;
END
$private_schema_privileges$;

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

-- Exercise the paired Cloud Shell database protocol end-to-end with synthetic identities.
DO $cloud_shell_bridge$
DECLARE
  pairing_code text := repeat('a', 48);
  paired jsonb;
  claimed jsonb;
  task_result jsonb;
  device_id uuid;
  task_id uuid;
  device_token text;
  rejected boolean := false;
BEGIN
  IF NOT has_schema_privilege('authenticated', 'private', 'USAGE')
     OR has_schema_privilege('anon', 'private', 'USAGE') THEN
    RAISE EXCEPTION 'Cloud Shell bridge must preserve authenticated private helper usage without granting anon usage.';
  END IF;
  IF has_table_privilege('authenticated', 'private.evo_cloud_shell_devices', 'SELECT')
     OR has_table_privilege('authenticated', 'private.evo_cloud_shell_tasks', 'SELECT')
     OR has_table_privilege('anon', 'private.evo_cloud_shell_devices', 'SELECT') THEN
    RAISE EXCEPTION 'Cloud Shell bridge tables must not be directly readable by API roles.';
  END IF;
  IF has_function_privilege('anon', 'public.evo_cloud_shell_create_pairing(text)', 'EXECUTE')
     OR NOT has_function_privilege('authenticated', 'public.evo_cloud_shell_create_pairing(text)', 'EXECUTE')
     OR NOT has_function_privilege('anon', 'public.evo_cloud_shell_pair_device(text,text)', 'EXECUTE') THEN
    RAISE EXCEPTION 'Cloud Shell pairing RPC grants are incorrectly scoped.';
  END IF;

  PERFORM set_config('request.jwt.claim.sub', '31111111-1111-4111-8111-111111111111', true);
  PERFORM public.evo_cloud_shell_create_pairing(private.evo_cloud_shell_hash(pairing_code));
  paired := public.evo_cloud_shell_pair_device(pairing_code, 'ci-cloud-shell');
  device_id := (paired->>'device_id')::uuid;
  device_token := paired->>'device_token';
  IF device_id IS NULL OR device_token !~ '^[a-f0-9]{64}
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

SET LOCAL ROLE authenticated;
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
END;
$$;

ROLLBACK;
 THEN
    RAISE EXCEPTION 'Cloud Shell pairing did not issue a valid device credential.';
  END IF;

  task_id := public.evo_cloud_shell_enqueue_task(device_id, 'inspect');
  claimed := public.evo_cloud_shell_claim_task(device_token);
  IF claimed->>'task_id' <> 'inspect' OR (claimed->>'id')::uuid <> task_id THEN
    RAISE EXCEPTION 'Paired Cloud Shell worker could not claim its owner-queued inspection task.';
  END IF;
  IF NOT public.evo_cloud_shell_complete_task(
    device_token, task_id, (claimed->>'lease_token')::uuid,
    jsonb_build_object('status', 'completed', 'taskId', 'inspect'), null
  ) THEN
    RAISE EXCEPTION 'Cloud Shell worker completion with the active lease was rejected.';
  END IF;
  task_result := public.evo_cloud_shell_get_task(task_id);
  IF task_result->>'status' <> 'completed'
     OR task_result->'result'->>'taskId' <> 'inspect' THEN
    RAISE EXCEPTION 'Owner could not read the completed Cloud Shell task result.';
  END IF;

  -- The one-use pairing code cannot be exchanged twice.
  BEGIN
    PERFORM public.evo_cloud_shell_pair_device(pairing_code, 'duplicate-pair');
  EXCEPTION WHEN insufficient_privilege THEN
    rejected := true;
  END;
  IF NOT rejected THEN RAISE EXCEPTION 'Cloud Shell pairing code was reusable.'; END IF;

  -- A different owner cannot read or revoke this device.
  PERFORM set_config('request.jwt.claim.sub', '32222222-2222-4222-8222-222222222222', true);
  IF public.evo_cloud_shell_get_task(task_id) IS NOT NULL
     OR public.evo_cloud_shell_revoke_device(device_id) THEN
    RAISE EXCEPTION 'Cross-owner Cloud Shell access was not denied.';
  END IF;

  PERFORM set_config('request.jwt.claim.sub', '31111111-1111-4111-8111-111111111111', true);
  IF NOT public.evo_cloud_shell_revoke_device(device_id) THEN
    RAISE EXCEPTION 'Cloud Shell owner could not revoke their paired device.';
  END IF;
  IF public.evo_cloud_shell_device_heartbeat(device_token, 'idle', '{}'::jsonb) THEN
    RAISE EXCEPTION 'Revoked Cloud Shell device credential remained active.';
  END IF;
END
$cloud_shell_bridge$;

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

SET LOCAL ROLE authenticated;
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
END;
$$;

ROLLBACK;
