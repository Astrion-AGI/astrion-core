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
  v_token_a uuid;
  v_token_b uuid;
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

  v_token_a := (v_claim->>'lease_token')::uuid;
  IF v_token_a IS NULL THEN RAISE EXCEPTION 'First claim did not return a fencing token.'; END IF;
  IF v_claim->'lease_history'->0->>'event_type' IS DISTINCT FROM 'claimed' THEN
    RAISE EXCEPTION 'Execution task claim must use the execution claim counter.';
  END IF;
  IF jsonb_array_length(v_claim->'lease_history') <> 1
     OR (v_claim->>'lease_history_complete')::boolean IS DISTINCT FROM true
     OR (v_claim->>'lease_history_count')::integer <> 1 THEN
    RAISE EXCEPTION 'The first claim did not return a complete bounded lease history.';
  END IF;

  v_claim_again := public.evo_claim_engineering_task('worker-b');
  IF v_claim_again IS NOT NULL THEN
    RAISE EXCEPTION 'A second worker claimed a task with an active lease.';
  END IF;

  v_heartbeat := public.evo_heartbeat_engineering_task(v_task_id, 'worker-a', v_token_a);
  IF v_heartbeat IS NOT TRUE THEN
    RAISE EXCEPTION 'Current worker could not extend its active engineering task lease.';
  END IF;

  IF public.evo_heartbeat_engineering_task(v_task_id, 'worker-b', v_token_a) IS NOT FALSE THEN
    RAISE EXCEPTION 'A different worker extended another worker lease.';
  END IF;

  IF public.evo_release_engineering_task(v_task_id, 'worker-b', v_token_a) IS NOT FALSE THEN
    RAISE EXCEPTION 'A different worker released another worker lease.';
  END IF;

  UPDATE private.evo_engineering_tasks
  SET lease_expires_at = now() - interval '1 second'
  WHERE task_id = v_task_id;

  v_claim_again := public.evo_claim_engineering_task('worker-b');
  IF v_claim_again IS NULL OR v_claim_again->>'lease_owner' <> 'worker-b' THEN
    RAISE EXCEPTION 'A new worker could not recover a task after its lease expired.';
  END IF;

  v_token_b := (v_claim_again->>'lease_token')::uuid;
  IF v_token_b IS NULL OR v_token_b = v_token_a THEN RAISE EXCEPTION 'Recovery did not issue a fresh fencing token.'; END IF;
  IF jsonb_array_length(v_claim_again->'lease_history') <> 3
     OR (v_claim_again->>'lease_history_complete')::boolean IS DISTINCT FROM true
     OR (v_claim_again->>'lease_history_count')::integer <> 3 THEN
    RAISE EXCEPTION 'The recovered claim did not include the complete prior lease-attempt history.';
  END IF;

  IF public.evo_heartbeat_engineering_task(v_task_id, 'worker-a', v_token_a) IS NOT FALSE THEN
    RAISE EXCEPTION 'The former worker retained lease authority after recovery.';
  END IF;

  v_released := public.evo_release_engineering_task(v_task_id, 'worker-b', v_token_b);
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

DO $evo_lease_write$
DECLARE
  v_task_id text := 'task-lease-write-001';
  v_claim jsonb;
  v_snapshot jsonb;
  v_result jsonb;
  v_rejected boolean := false;
  v_token_a uuid;
  v_token_b uuid;
BEGIN
  PERFORM set_config('request.jwt.claim.role', 'service_role', true);
  PERFORM set_config('request.jwt.claims', '{"role":"service_role"}', true);

  UPDATE private.evo_engineering_tasks
  SET state = 'ready_for_review',
      snapshot = jsonb_set(snapshot, '{state}', '"ready_for_review"'::jsonb)
  WHERE task_id = 'task-lease-test-001';

  INSERT INTO private.evo_engineering_tasks (
    task_id, requested_by, repository, base_ref, state, revision, snapshot
  ) VALUES (
    v_task_id,
    '32222222-2222-4222-8222-222222222222',
    'Astrion-AGI/astrion-core',
    'feat/astrion-racing-foundation',
    'executing',
    1,
    jsonb_build_object(
      'taskId', v_task_id,
      'requestedBy', '32222222-2222-4222-8222-222222222222',
      'repository', 'Astrion-AGI/astrion-core',
      'baseRef', 'feat/astrion-racing-foundation',
      'state', 'executing',
      'revision', 1,
      'events', jsonb_build_array(jsonb_build_object('revision', 1, 'from', 'awaiting_approval', 'to', 'executing'))
    )
  );

  v_claim := public.evo_claim_engineering_task('worker-a');
  IF v_claim IS NULL OR v_claim->>'task_id' <> v_task_id OR v_claim->>'lease_owner' <> 'worker-a' THEN
    RAISE EXCEPTION 'Worker A could not claim the task before the lease-bound update test.';
  END IF;

  v_token_a := (v_claim->>'lease_token')::uuid;
  IF v_token_a IS NULL THEN RAISE EXCEPTION 'Worker A claim did not return a fencing token.'; END IF;

  v_snapshot := jsonb_build_object(
    'taskId', v_task_id,
    'state', 'testing',
    'revision', 2,
    'events', jsonb_build_array(
      jsonb_build_object('revision', 1, 'from', 'awaiting_approval', 'to', 'executing'),
      jsonb_build_object('revision', 2, 'from', 'executing', 'to', 'testing')
    )
  );
  v_result := public.evo_update_fenced_engineering_task(v_task_id, 'worker-a', v_token_a, 1, v_snapshot);
  IF v_result->>'lease_owner' <> 'worker-a' OR (v_result->>'revision')::integer <> 2 THEN
    RAISE EXCEPTION 'The current lease owner could not save its next task revision.';
  END IF;

  v_snapshot := jsonb_set(v_snapshot, '{revision}', '3'::jsonb);
  v_snapshot := jsonb_set(v_snapshot, '{events,1,revision}', '3'::jsonb);
  BEGIN
    PERFORM public.evo_update_fenced_engineering_task(v_task_id, 'worker-b', v_token_a, 2, v_snapshot);
  EXCEPTION WHEN serialization_failure THEN
    v_rejected := true;
  END;
  IF NOT v_rejected THEN
    RAISE EXCEPTION 'A different worker updated a task while worker A held the active lease.';
  END IF;

  UPDATE private.evo_engineering_tasks
  SET lease_expires_at = now() - interval '1 second'
  WHERE task_id = v_task_id;
  v_claim := public.evo_claim_engineering_task('worker-a');
  IF v_claim IS NULL OR v_claim->>'task_id' <> v_task_id OR v_claim->>'lease_owner' <> 'worker-a' THEN
    RAISE EXCEPTION 'The same worker identity could not reclaim its task after lease expiry.';
  END IF;
  v_token_b := (v_claim->>'lease_token')::uuid;
  IF v_token_b IS NULL OR v_token_b = v_token_a THEN
    RAISE EXCEPTION 'A reused worker identity did not receive a fresh fencing token.';
  END IF;
  IF public.evo_heartbeat_engineering_task(v_task_id, 'worker-a', v_token_a) IS NOT FALSE THEN
    RAISE EXCEPTION 'A stale token renewed a lease after the same worker identity reclaimed it.';
  END IF;
  IF public.evo_release_engineering_task(v_task_id, 'worker-a', v_token_a) IS NOT FALSE THEN
    RAISE EXCEPTION 'A stale token released a lease after the same worker identity reclaimed it.';
  END IF;

  v_rejected := false;
  BEGIN
    PERFORM public.evo_update_fenced_engineering_task(v_task_id, 'worker-a', v_token_a, 2, v_snapshot);
  EXCEPTION WHEN serialization_failure THEN
    v_rejected := true;
  END;
  IF NOT v_rejected THEN
    RAISE EXCEPTION 'The former lease owner updated a task after lease recovery.';
  END IF;

  v_snapshot := jsonb_build_object(
    'taskId', v_task_id,
    'state', 'ready_for_review',
    'revision', 3,
    'events', jsonb_build_array(
      jsonb_build_object('revision', 1, 'from', 'awaiting_approval', 'to', 'executing'),
      jsonb_build_object('revision', 2, 'from', 'executing', 'to', 'testing'),
      jsonb_build_object('revision', 3, 'from', 'testing', 'to', 'ready_for_review')
    )
  );
  v_result := public.evo_update_fenced_engineering_task(v_task_id, 'worker-a', v_token_b, 2, v_snapshot);
  IF v_result->>'lease_owner' <> 'worker-a' OR (v_result->>'state') <> 'ready_for_review' THEN
    RAISE EXCEPTION 'The recovered lease owner could not save the task result.';
  END IF;

  v_rejected := false;
  BEGIN
    PERFORM public.evo_update_fenced_engineering_task(
      v_task_id,
      'worker-a',
      v_token_b,
      3,
      jsonb_build_object('taskId', v_task_id, 'state', 'ready_for_review', 'revision', 4)
    );
  EXCEPTION WHEN invalid_parameter_value THEN
    v_rejected := true;
  END;
  IF NOT v_rejected THEN
    RAISE EXCEPTION 'The lease-bound update accepted a snapshot with missing event history.';
  END IF;

  IF (SELECT revision FROM private.evo_engineering_tasks WHERE task_id = v_task_id) <> 3 THEN
    RAISE EXCEPTION 'A rejected malformed snapshot changed the persisted task revision.';
  END IF;

  IF public.evo_heartbeat_engineering_task(v_task_id, 'worker-a', v_token_b) IS NOT TRUE THEN
    RAISE EXCEPTION 'The current worker lease could not remain valid during terminal-state cleanup.';
  END IF;
  IF public.evo_release_engineering_task(v_task_id, 'worker-a', v_token_b) IS NOT TRUE THEN
    RAISE EXCEPTION 'The current worker could not release its terminal task lease.';
  END IF;
END;
$evo_lease_write$;

DO $evo_owner_write$
DECLARE
  v_task_id text := 'task-owner-write-001';
  v_owner uuid := '33333333-3333-4333-8333-333333333333';
  v_claim jsonb;
  v_snapshot jsonb;
  v_result jsonb;
  v_rejected boolean := false;
BEGIN
  PERFORM set_config('request.jwt.claim.role', 'service_role', true);
  PERFORM set_config('request.jwt.claims', '{"role":"service_role"}', true);

  INSERT INTO private.evo_engineering_tasks (
    task_id, requested_by, repository, base_ref, state, revision, snapshot
  ) VALUES (
    v_task_id,
    v_owner,
    'Astrion-AGI/astrion-core',
    'feat/astrion-racing-foundation',
    'planning',
    1,
    jsonb_build_object(
      'taskId', v_task_id,
      'requestedBy', v_owner::text,
      'repository', 'Astrion-AGI/astrion-core',
      'baseRef', 'feat/astrion-racing-foundation',
      'state', 'planning',
      'revision', 1,
      'events', jsonb_build_array(jsonb_build_object('revision', 1, 'from', 'queued', 'to', 'planning'))
    )
  );

  v_snapshot := jsonb_build_object(
    'taskId', v_task_id,
    'requestedBy', v_owner::text,
    'state', 'awaiting_approval',
    'revision', 2,
    'events', jsonb_build_array(
      jsonb_build_object('revision', 1, 'from', 'queued', 'to', 'planning'),
      jsonb_build_object('revision', 2, 'from', 'planning', 'to', 'awaiting_approval')
    )
  );

  v_rejected := false;
  BEGIN
    PERFORM public.evo_update_owner_engineering_task(
      v_task_id,
      '44444444-4444-4444-8444-444444444444',
      1,
      v_snapshot
    );
  EXCEPTION WHEN invalid_parameter_value THEN
    v_rejected := true;
  END;
  IF NOT v_rejected THEN
    RAISE EXCEPTION 'A different owner updated another user engineering task.';
  END IF;

  v_result := public.evo_update_owner_engineering_task(v_task_id, v_owner, 1, v_snapshot);
  IF v_result->>'requested_by' <> v_owner::text OR v_result->>'state' <> 'awaiting_approval' THEN
    RAISE EXCEPTION 'The task owner could not save a planning/proposal update.';
  END IF;

  v_snapshot := jsonb_build_object(
    'taskId', v_task_id,
    'requestedBy', v_owner::text,
    'state', 'executing',
    'revision', 3,
    'events', jsonb_build_array(
      jsonb_build_object('revision', 1, 'from', 'queued', 'to', 'planning'),
      jsonb_build_object('revision', 2, 'from', 'planning', 'to', 'awaiting_approval'),
      jsonb_build_object('revision', 3, 'from', 'awaiting_approval', 'to', 'executing')
    )
  );
  v_result := public.evo_update_owner_engineering_task(v_task_id, v_owner, 2, v_snapshot);
  IF v_result->>'state' <> 'executing' THEN
    RAISE EXCEPTION 'The task owner could not persist the explicit approval transition.';
  END IF;

  v_claim := public.evo_claim_engineering_task('worker-a');
  IF v_claim IS NULL OR v_claim->>'task_id' <> v_task_id OR v_claim->>'lease_owner' <> 'worker-a' THEN
    RAISE EXCEPTION 'Hosted worker could not claim the owner-approved task.';
  END IF;

  v_snapshot := jsonb_build_object(
    'taskId', v_task_id,
    'requestedBy', v_owner::text,
    'state', 'blocked',
    'revision', 4,
    'events', jsonb_build_array(
      jsonb_build_object('revision', 1, 'from', 'queued', 'to', 'planning'),
      jsonb_build_object('revision', 2, 'from', 'planning', 'to', 'awaiting_approval'),
      jsonb_build_object('revision', 3, 'from', 'awaiting_approval', 'to', 'executing'),
      jsonb_build_object('revision', 4, 'from', 'executing', 'to', 'blocked')
    )
  );
  v_rejected := false;
  BEGIN
    PERFORM public.evo_update_owner_engineering_task(v_task_id, v_owner, 3, v_snapshot);
  EXCEPTION WHEN serialization_failure THEN
    v_rejected := true;
  END;
  IF NOT v_rejected THEN
    RAISE EXCEPTION 'An owner updated a task while a hosted worker held an active lease.';
  END IF;

  IF (SELECT revision FROM private.evo_engineering_tasks WHERE task_id = v_task_id) <> 3 THEN
    RAISE EXCEPTION 'A rejected owner update changed the active worker task revision.';
  END IF;
END;
$evo_owner_write$;

DO $evo_lease_acl$
BEGIN
  IF has_function_privilege('anon', 'public.evo_update_owner_engineering_task(text,uuid,integer,jsonb)', 'EXECUTE')
     OR has_function_privilege('authenticated', 'public.evo_update_owner_engineering_task(text,uuid,integer,jsonb)', 'EXECUTE')
     OR NOT has_function_privilege('service_role', 'public.evo_update_owner_engineering_task(text,uuid,integer,jsonb)', 'EXECUTE')
     OR has_function_privilege('anon', 'public.evo_update_fenced_engineering_task(text,text,uuid,integer,jsonb)', 'EXECUTE')
     OR has_function_privilege('authenticated', 'public.evo_update_fenced_engineering_task(text,text,uuid,integer,jsonb)', 'EXECUTE')
     OR NOT has_function_privilege('service_role', 'public.evo_update_fenced_engineering_task(text,text,uuid,integer,jsonb)', 'EXECUTE')
     OR has_function_privilege('service_role', 'public.evo_update_engineering_task(text,integer,jsonb)', 'EXECUTE')
     OR has_function_privilege('anon', 'public.evo_claim_engineering_task(text)', 'EXECUTE')
     OR has_function_privilege('authenticated', 'public.evo_claim_engineering_task(text)', 'EXECUTE')
     OR NOT has_function_privilege('service_role', 'public.evo_claim_engineering_task(text)', 'EXECUTE')
     OR has_function_privilege('anon', 'public.evo_heartbeat_engineering_task(text,text,uuid)', 'EXECUTE')
     OR has_function_privilege('authenticated', 'public.evo_heartbeat_engineering_task(text,text,uuid)', 'EXECUTE')
     OR NOT has_function_privilege('service_role', 'public.evo_heartbeat_engineering_task(text,text,uuid)', 'EXECUTE')
     OR has_function_privilege('anon', 'public.evo_release_engineering_task(text,text,uuid)', 'EXECUTE')
     OR has_function_privilege('authenticated', 'public.evo_release_engineering_task(text,text,uuid)', 'EXECUTE')
     OR NOT has_function_privilege('service_role', 'public.evo_release_engineering_task(text,text,uuid)', 'EXECUTE')
     OR has_function_privilege('service_role', 'public.evo_heartbeat_engineering_task(text,text)', 'EXECUTE')
     OR has_function_privilege('service_role', 'public.evo_release_engineering_task(text,text)', 'EXECUTE')
     OR has_function_privilege('service_role', 'public.evo_update_leased_engineering_task(text,text,integer,jsonb)', 'EXECUTE') THEN
    RAISE EXCEPTION 'Engineering task lease RPC ACL is not service-role-only.';
  END IF;

  IF has_table_privilege('anon', 'private.evo_engineering_task_lease_events', 'SELECT')
     OR has_table_privilege('authenticated', 'private.evo_engineering_task_lease_events', 'SELECT') THEN
    RAISE EXCEPTION 'Engineering task lease audit events are exposed to client roles.';
  END IF;
END;
$evo_lease_acl$;


DO $evo_lifecycle_claims$
DECLARE
  v_state text;
  v_task_id text;
  v_claim jsonb;
BEGIN
  PERFORM set_config('request.jwt.claim.role', 'service_role', true);
  PERFORM set_config('request.jwt.claims', '{"role":"service_role"}', true);
  FOREACH v_state IN ARRAY ARRAY['queued','inspecting','planning','repairing'] LOOP
    v_task_id := 'task-life-claim-' || CASE v_state
      WHEN 'queued' THEN '001'
      WHEN 'inspecting' THEN '002'
      WHEN 'planning' THEN '003'
      ELSE '004'
    END;
    INSERT INTO private.evo_engineering_tasks (
      task_id, requested_by, repository, base_ref, state, revision, snapshot, created_at, updated_at
    ) VALUES (
      v_task_id,
      '55555555-5555-4555-8555-555555555555',
      'Astrion-AGI/astrion-core',
      'feat/astrion-racing-foundation',
      v_state,
      CASE WHEN v_state = 'queued' THEN 0 ELSE 1 END,
      jsonb_build_object(
        'taskId', v_task_id,
        'requestedBy', '55555555-5555-4555-8555-555555555555',
        'repository', 'Astrion-AGI/astrion-core',
        'baseRef', 'feat/astrion-racing-foundation',
        'baseSha', repeat('a', 40),
        'state', v_state,
        'revision', CASE WHEN v_state = 'queued' THEN 0 ELSE 1 END,
        'events', CASE WHEN v_state = 'queued'
          THEN jsonb_build_array(jsonb_build_object('revision', 0, 'from', NULL, 'to', 'queued', 'actor', 'owner', 'message', 'Task accepted.', 'at', now()))
          ELSE jsonb_build_array(jsonb_build_object(
            'revision', 1,
            'from', CASE v_state WHEN 'inspecting' THEN 'queued' WHEN 'planning' THEN 'inspecting' ELSE 'testing' END,
            'to', v_state,
            'actor', 'fixture',
            'message', 'Lifecycle claim fixture.',
            'at', now()
          ))
        END
      ),
      now() - interval '1 day',
      now() - interval '1 day'
    );
    v_claim := public.evo_claim_engineering_task('lifecycle-worker');
    IF v_claim IS NULL OR v_claim->>'task_id' <> v_task_id OR v_claim->>'lease_owner' <> 'lifecycle-worker' THEN
      RAISE EXCEPTION 'Fenced worker did not claim eligible lifecycle state %; received %.', v_state, coalesce(v_claim->>'task_id', 'null');
    END IF;
    IF v_claim->>'lease_token' IS NULL OR (v_claim->>'lease_history_complete')::boolean IS DISTINCT FROM true THEN
      RAISE EXCEPTION 'Lifecycle claim did not include a fenced token and complete lease history for %.', v_state;
    END IF;
    IF v_claim->'lease_history'->0->>'event_type' IS DISTINCT FROM 'lifecycle_claimed' THEN
      RAISE EXCEPTION 'Lifecycle state % did not use the separate lifecycle claim counter.', v_state;
    END IF;
    IF public.evo_release_engineering_task(v_task_id, 'lifecycle-worker', (v_claim->>'lease_token')::uuid) IS NOT TRUE THEN
      RAISE EXCEPTION 'Lifecycle worker could not release its lease for %.', v_state;
    END IF;
    UPDATE private.evo_engineering_tasks
    SET state = 'blocked', snapshot = jsonb_set(snapshot, '{state}', '"blocked"'::jsonb)
    WHERE task_id = v_task_id;
  END LOOP;
END;
$evo_lifecycle_claims$;

ROLLBACK;
