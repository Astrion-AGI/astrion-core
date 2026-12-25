-- Durable engineering-task lease claim, heartbeat, recovery and ACL tests.
-- Run after all migrations in an isolated PostgreSQL/Supabase-compatible database.
BEGIN;

DO $$
DECLARE
  v_task_id text := 'task-lease-test-001';
  v_claim jsonb;
  v_claim_again jsonb;
  v_heartbeat boolean;
  v_released boolean;
  v_claimed_events integer;
  v_heartbeat_events integer;
  v_released_events integer;
  v_rejected boolean := false;
BEGIN
  PERFORM set_config('request.jwt.claim.role', 'service_role', true);
  PERFORM set_config('request.jwt.claims', '{"role":"service_role"}', true);

  INSERT INTO private.evo_engineering_tasks (
    task_id, requested_by, repository, base_ref, state, revision, snapshot
  ) VALUES (
    v_task_id,
    '31111111-1111-4111-8111-111111111111',
    'Astrion-AGI/astrion-core',
    'feat/astrion-racing-foundation',
    'executing',
    1,
    jsonb_build_object(
      'taskId', v_task_id,
      'requestedBy', '31111111-1111-4111-8111-111111111111',
      'repository', 'Astrion-AGI/astrion-core',
      'baseRef', 'feat/astrion-racing-foundation',
      'state', 'executing',
      'revision', 1,
      'events', jsonb_build_array(jsonb_build_object('revision', 1, 'from', 'awaiting_approval', 'to', 'executing'))
    )
  );

  v_claim := public.evo_claim_engineering_task('worker-a');
  IF v_claim IS NULL OR v_claim->>'task_id' <> v_task_id OR v_claim->>'lease_owner' <> 'worker-a' THEN
    RAISE EXCEPTION 'First hosted worker did not atomically claim the executing task.';
  END IF;

  v_claim_again := public.evo_claim_engineering_task('worker-b');
  IF v_claim_again IS NOT NULL THEN
    RAISE EXCEPTION 'A second worker claimed a task with an active lease.';
  END IF;

  v_heartbeat := public.evo_heartbeat_engineering_task(v_task_id, 'worker-a');
  IF v_heartbeat IS NOT TRUE THEN
    RAISE EXCEPTION 'Current worker could not extend its active engineering task lease.';
  END IF;

  IF public.evo_heartbeat_engineering_task(v_task_id, 'worker-b') IS NOT FALSE THEN
    RAISE EXCEPTION 'A different worker extended another worker lease.';
  END IF;

  IF public.evo_release_engineering_task(v_task_id, 'worker-b') IS NOT FALSE THEN
    RAISE EXCEPTION 'A different worker released another worker lease.';
  END IF;

  UPDATE private.evo_engineering_tasks
  SET lease_expires_at = now() - interval '1 second'
  WHERE task_id = v_task_id;

  v_claim_again := public.evo_claim_engineering_task('worker-b');
  IF v_claim_again IS NULL OR v_claim_again->>'lease_owner' <> 'worker-b' THEN
    RAISE EXCEPTION 'A new worker could not recover a task after its lease expired.';
  END IF;

  IF public.evo_heartbeat_engineering_task(v_task_id, 'worker-a') IS NOT FALSE THEN
    RAISE EXCEPTION 'The former worker retained lease authority after recovery.';
  END IF;

  v_released := public.evo_release_engineering_task(v_task_id, 'worker-b');
  IF v_released IS NOT TRUE THEN
    RAISE EXCEPTION 'Current worker could not release its engineering task lease.';
  END IF;

  SELECT count(*) INTO v_claimed_events
  FROM private.evo_engineering_task_lease_events
  WHERE task_id = v_task_id AND event_type = 'claimed';
  SELECT count(*) INTO v_heartbeat_events
  FROM private.evo_engineering_task_lease_events
  WHERE task_id = v_task_id AND event_type = 'heartbeat';
  SELECT count(*) INTO v_released_events
  FROM private.evo_engineering_task_lease_events
  WHERE task_id = v_task_id AND event_type = 'released';
  IF v_claimed_events <> 2 OR v_heartbeat_events <> 1 OR v_released_events <> 1 THEN
    RAISE EXCEPTION 'Engineering lease audit events are incomplete.';
  END IF;

  PERFORM set_config('request.jwt.claim.role', 'authenticated', true);
  PERFORM set_config('request.jwt.claims', '{"role":"authenticated"}', true);
  BEGIN
    PERFORM public.evo_claim_engineering_task('untrusted-worker');
  EXCEPTION WHEN insufficient_privilege THEN
    v_rejected := true;
  END;
  IF NOT v_rejected THEN
    RAISE EXCEPTION 'A non-service role claimed an engineering task.';
  END IF;
END;
$$;

DO $$
BEGIN
  IF has_function_privilege('anon', 'public.evo_claim_engineering_task(text)', 'EXECUTE')
     OR has_function_privilege('authenticated', 'public.evo_claim_engineering_task(text)', 'EXECUTE')
     OR NOT has_function_privilege('service_role', 'public.evo_claim_engineering_task(text)', 'EXECUTE')
     OR has_function_privilege('anon', 'public.evo_heartbeat_engineering_task(text,text)', 'EXECUTE')
     OR has_function_privilege('authenticated', 'public.evo_heartbeat_engineering_task(text,text)', 'EXECUTE')
     OR NOT has_function_privilege('service_role', 'public.evo_heartbeat_engineering_task(text,text)', 'EXECUTE')
     OR has_function_privilege('anon', 'public.evo_release_engineering_task(text,text)', 'EXECUTE')
     OR has_function_privilege('authenticated', 'public.evo_release_engineering_task(text,text)', 'EXECUTE')
     OR NOT has_function_privilege('service_role', 'public.evo_release_engineering_task(text,text)', 'EXECUTE') THEN
    RAISE EXCEPTION 'Engineering task lease RPC ACL is not service-role-only.';
  END IF;

  IF has_table_privilege('anon', 'private.evo_engineering_task_lease_events', 'SELECT')
     OR has_table_privilege('authenticated', 'private.evo_engineering_task_lease_events', 'SELECT') THEN
    RAISE EXCEPTION 'Engineering task lease audit events are exposed to client roles.';
  END IF;
END;
$$;

ROLLBACK;
