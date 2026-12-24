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

-- Seed a synthetic owner-approved task to exercise the privileged handoff.
DO $bridge_seed$
DECLARE
  v_proposal jsonb := jsonb_build_object('objective','Synthetic approved bridge test','files',jsonb_build_array(jsonb_build_object('path','evo/bridge-test.mjs','operation','create','content','export const bridgeTest = true;')));
BEGIN
  INSERT INTO private.evo_engineering_tasks(task_id,requested_by,repository,base_ref,state,revision,snapshot)
  VALUES ('task-bridge-0001','31111111-1111-4111-8111-111111111111','Astrion-AGI/astrion-core','main','awaiting_approval',2,
    jsonb_build_object(
      'schemaVersion',1,'taskId','task-bridge-0001','requestedBy','31111111-1111-4111-8111-111111111111',
      'repository','Astrion-AGI/astrion-core','baseRef','main','state','awaiting_approval','revision',2,
      'proposal',v_proposal,'proposalHash',repeat('a',64),'executionBaseSha',repeat('b',40),
      'executionBranch','evo/task-task-bridge-0001',
      'approvals',jsonb_build_array(jsonb_build_object('scope','exact-code-task','approvedBy','31111111-1111-4111-8111-111111111111',
        'taskHash',repeat('a',64),'expiresAt',(extract(epoch FROM clock_timestamp()+interval '5 minutes')*1000)::bigint,'consumed',true)),
      'events',jsonb_build_array(jsonb_build_object('revision',0,'to','queued'),jsonb_build_object('revision',2,'to','awaiting_approval'))
    ));
END;
$bridge_seed$;

SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claim.sub','31111111-1111-4111-8111-111111111111',true);
DO $owner_apply_denial$
DECLARE rejected boolean := false;
BEGIN
  BEGIN
    PERFORM public.evo_enqueue_workspace_command('workspace_apply',
      jsonb_build_object('taskId','task-bridge-0001','task','{}'::jsonb,'approval','{}'::jsonb));
  EXCEPTION WHEN insufficient_privilege THEN rejected := true;
  END;
  IF NOT rejected THEN RAISE EXCEPTION 'Owner was allowed to manufacture a workspace_apply command.'; END IF;
END;
$owner_apply_denial$;
RESET ROLE;

SET LOCAL ROLE service_role;
SELECT set_config('request.jwt.claim.role','service_role',true);
DO $service_apply_handoff$
DECLARE
  v_snapshot jsonb;
  v_grant jsonb;
  v_result jsonb;
  v_command_id uuid;
  v_expiry bigint;
  rejected boolean := false;
BEGIN
  SELECT snapshot,(snapshot->'approvals'->0->>'expiresAt')::bigint
    INTO v_snapshot,v_expiry FROM private.evo_engineering_tasks WHERE task_id='task-bridge-0001';
  v_grant := jsonb_build_object('taskId','task-bridge-0001','taskHash',repeat('a',64),
    'approvedBy','31111111-1111-4111-8111-111111111111','baseSha',repeat('b',40),
    'branch','evo/task-task-bridge-0001','expiresAt',v_expiry,'nonce',repeat('c',32));
  v_snapshot := jsonb_set(v_snapshot,'{state}','"executing"'::jsonb);
  v_snapshot := jsonb_set(v_snapshot,'{revision}','4'::jsonb);
  v_snapshot := jsonb_set(v_snapshot,'{executionGrant}',v_grant);
  v_snapshot := jsonb_set(v_snapshot,'{events}',(v_snapshot->'events')||jsonb_build_array(
    jsonb_build_object('revision',3,'from','awaiting_approval','to','awaiting_approval','actor','31111111-1111-4111-8111-111111111111'),
    jsonb_build_object('revision',4,'from','awaiting_approval','to','executing','actor','31111111-1111-4111-8111-111111111111')));
  v_result := public.evo_enqueue_approved_engineering_apply('task-bridge-0001',2,v_snapshot,v_grant);
  v_command_id := (v_result->>'command_id')::uuid;
  IF v_result->>'state'<>'executing' OR (v_result->>'revision')::integer<>4 THEN
    RAISE EXCEPTION 'Approved task and queue handoff did not transition atomically.';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM private.evo_control_commands WHERE id=v_command_id
    AND command='workspace_apply' AND requested_by='31111111-1111-4111-8111-111111111111'
    AND payload->>'taskId'='task-bridge-0001'
    AND payload->'approval'->>'taskHash'=repeat('a',64)
    AND payload->'approval'->>'baseSha'=repeat('b',40)
    AND payload->'approval'->>'nonce'=repeat('c',32)) THEN
    RAISE EXCEPTION 'Queued apply payload did not preserve the exact owner grant.';
  END IF;
  BEGIN
    PERFORM public.evo_enqueue_approved_engineering_apply('task-bridge-0001',2,v_snapshot,v_grant);
  EXCEPTION WHEN insufficient_privilege THEN rejected := true;
  END;
  IF NOT rejected OR (SELECT count(*) FROM private.evo_control_commands WHERE command='workspace_apply' AND payload->>'taskId'='task-bridge-0001')<>1 THEN
    RAISE EXCEPTION 'Duplicate approved apply handoff was not rejected.';
  END IF;
END;
$service_apply_handoff$;
RESET ROLE;

DO $bridge_acl$
BEGIN
  IF has_function_privilege('anon','public.evo_enqueue_approved_engineering_apply(text,integer,jsonb,jsonb)','EXECUTE')
     OR has_function_privilege('authenticated','public.evo_enqueue_approved_engineering_apply(text,integer,jsonb,jsonb)','EXECUTE')
     OR NOT has_function_privilege('service_role','public.evo_enqueue_approved_engineering_apply(text,integer,jsonb,jsonb)','EXECUTE') THEN
    RAISE EXCEPTION 'Approved engineering apply bridge must be service-role-only.';
  END IF;
END;
$bridge_acl$;

ROLLBACK;
