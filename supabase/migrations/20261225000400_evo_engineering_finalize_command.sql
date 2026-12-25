-- Add the supervised engineering CI-finalization command to every owner/worker
-- boundary. This is forward-only; do not edit or replay earlier migrations.

ALTER TABLE private.evo_control_commands
  DROP CONSTRAINT IF EXISTS evo_control_commands_command_check;

ALTER TABLE private.evo_control_commands
  ADD CONSTRAINT evo_control_commands_command_check
  CHECK (command = ANY (ARRAY[
    'start','status','stop','navigate','inspect','plan','prepare','execute',
    'github_status','github_repositories','github_issues','github_pulls','github_workflows',
    'workspace_status','workspace_read','workspace_apply','workspace_test',
    'code_generate','code_repair',
    'codespaces_status','codespaces_start','codespaces_stop','codespaces_restart',
    'browser_health',
    'engineering_task_create','engineering_task_get','engineering_task_transition',
    'engineering_task_attach','engineering_task_approve','engineering_task_finalize'
  ]::text[]));

CREATE OR REPLACE FUNCTION public.evo_enqueue_workspace_command(
  p_command text,
  p_payload jsonb DEFAULT '{}'::jsonb
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public, private
AS $function$
DECLARE
  caller uuid := auth.uid();
  new_id uuid;
  hosted_commands text[] := ARRAY[
    'code_generate','code_repair','engineering_task_create','engineering_task_get',
    'engineering_task_transition','engineering_task_attach','engineering_task_approve',
    'engineering_task_finalize'
  ]::text[];
BEGIN
  IF caller IS NULL THEN
    RAISE EXCEPTION 'Authentication required.' USING ERRCODE = '42501';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.memberships WHERE user_id = caller AND role = 'owner') THEN
    RAISE EXCEPTION 'An ASTRION workspace membership is required.' USING ERRCODE = '42501';
  END IF;
  IF p_command <> ALL(ARRAY[
    'workspace_status','workspace_read','workspace_apply','workspace_test',
    'code_generate','code_repair',
    'codespaces_status','codespaces_start','codespaces_stop','codespaces_restart',
    'browser_health',
    'engineering_task_create','engineering_task_get','engineering_task_transition',
    'engineering_task_attach','engineering_task_approve','engineering_task_finalize'
  ]::text[]) THEN
    RAISE EXCEPTION 'Unsupported workspace command.' USING ERRCODE = '22023';
  END IF;
  IF p_payload IS NULL OR jsonb_typeof(p_payload) <> 'object' OR octet_length(p_payload::text) > 2000000 THEN
    RAISE EXCEPTION 'Workspace command payload is invalid or too large.' USING ERRCODE = '22023';
  END IF;
  IF p_command IN ('codespaces_status','codespaces_start','codespaces_stop','codespaces_restart','browser_health')
     AND p_payload <> '{}'::jsonb THEN
    RAISE EXCEPTION 'Codespace status and browser health commands accept no caller-supplied payload.' USING ERRCODE = '22023';
  END IF;

  -- Browser health is passive. Hosted engineering commands never wake a Codespace.
  IF p_command NOT IN ('codespaces_status','codespaces_start','codespaces_stop','codespaces_restart','browser_health')
     AND p_command <> ALL(hosted_commands)
     AND NOT EXISTS (
       SELECT 1 FROM private.evo_control_commands
       WHERE requested_by = caller
         AND command = 'codespaces_start'
         AND status IN ('queued','running')
     ) THEN
    INSERT INTO private.evo_control_commands(command, payload, requested_by)
    VALUES ('codespaces_start', '{}'::jsonb, caller);
  END IF;

  INSERT INTO private.evo_control_commands(command, payload, requested_by)
  VALUES (p_command, p_payload, caller)
  RETURNING id INTO new_id;
  RETURN new_id;
END;
$function$;

CREATE OR REPLACE FUNCTION public.evo_get_workspace_command(p_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, private, public, auth
AS $function$
DECLARE
  caller uuid := auth.uid();
  command_row jsonb;
BEGIN
  IF caller IS NULL THEN
    RAISE EXCEPTION 'Authentication required.' USING ERRCODE = '42501';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM public.memberships
    WHERE user_id = caller AND role = 'owner'
  ) THEN
    RAISE EXCEPTION 'An ASTRION workspace owner membership is required.' USING ERRCODE = '42501';
  END IF;
  SELECT jsonb_build_object(
    'id', id, 'command', command, 'status', status, 'result', result,
    'error', error, 'created_at', created_at, 'completed_at', completed_at
  )
  INTO command_row
  FROM private.evo_control_commands
  WHERE id = p_id
    AND requested_by = caller
    AND command = ANY(ARRAY[
      'workspace_status','workspace_read','workspace_apply','workspace_test',
      'code_generate','code_repair',
      'codespaces_status','codespaces_start','codespaces_stop','codespaces_restart',
      'browser_health',
      'engineering_task_create','engineering_task_get','engineering_task_transition',
      'engineering_task_attach','engineering_task_approve','engineering_task_finalize'
    ]::text[]);
  RETURN command_row;
END;
$function$;

CREATE OR REPLACE FUNCTION public.evo_claim_command()
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, private
AS $function$
DECLARE
  claimed jsonb;
  lifecycle_commands text[] := ARRAY[
    'codespaces_status','codespaces_start','codespaces_stop','codespaces_restart'
  ]::text[];
  controller_commands text[] := ARRAY[
    'status','github_status','github_repositories','github_issues',
    'github_pulls','github_workflows','code_generate','code_repair',
    'engineering_task_create','engineering_task_get','engineering_task_transition',
    'engineering_task_attach','engineering_task_approve','engineering_task_finalize'
  ]::text[];
  retryable_reads text[] := ARRAY['inspect']::text[];
BEGIN
  -- Keep hosted engineering commands out of the persistent Codespace lane.
  WITH expired AS (
    UPDATE private.evo_control_commands
    SET status = CASE
          WHEN attempt_count >= max_attempts THEN 'dead_letter'
          WHEN command = ANY(retryable_reads) THEN 'queued'
          ELSE 'failed'
        END,
        available_at = CASE
          WHEN attempt_count < max_attempts AND command = ANY(retryable_reads)
          THEN now() + make_interval(secs => least(300, 5 * power(2, greatest(attempt_count - 1, 0))::integer))
          ELSE available_at
        END,
        lease_expires_at = NULL,
        dead_lettered_at = CASE WHEN attempt_count >= max_attempts THEN now() ELSE NULL END,
        error = left(CASE
          WHEN attempt_count >= max_attempts THEN 'Codespace worker lease expired; retry budget exhausted.'
          WHEN command = ANY(retryable_reads) THEN 'Codespace browser read lease expired; queued for retry.'
          ELSE 'Codespace worker lease expired; command was not replayed automatically.'
        END, 500),
        completed_at = CASE
          WHEN attempt_count >= max_attempts OR command <> ALL(retryable_reads) THEN now()
          ELSE NULL
        END
    WHERE status = 'running'
      AND command <> ALL(lifecycle_commands || controller_commands)
      AND coalesce(lease_expires_at, claimed_at + interval '2 minutes') < now()
    RETURNING id, status, attempt_count
  )
  INSERT INTO private.evo_control_command_events(command_id, event_type, attempt, details)
  SELECT id,
         CASE WHEN status = 'dead_letter' THEN 'dead_lettered'
              WHEN status = 'queued' THEN 'lease_recovered'
              ELSE 'failed' END,
         attempt_count,
         jsonb_build_object('reason', 'lease_expired', 'worker', 'codespace')
  FROM expired;

  WITH next_command AS (
    SELECT id
    FROM private.evo_control_commands
    WHERE status = 'queued'
      AND available_at <= now()
      AND command <> ALL(lifecycle_commands || controller_commands)
    ORDER BY available_at ASC, created_at ASC
    FOR UPDATE SKIP LOCKED
    LIMIT 1
  )
  UPDATE private.evo_control_commands c
  SET status = 'running',
      claimed_at = now(),
      lease_expires_at = now() + interval '2 minutes',
      attempt_count = c.attempt_count + 1,
      error = NULL
  FROM next_command n
  WHERE c.id = n.id
  RETURNING to_jsonb(c) INTO claimed;

  IF claimed IS NOT NULL THEN
    INSERT INTO private.evo_control_command_events(command_id, event_type, attempt, details)
    VALUES ((claimed->>'id')::uuid, 'claimed', (claimed->>'attempt_count')::integer,
      jsonb_build_object('worker', 'codespace'));
  END IF;

  RETURN claimed;
END;
$function$;

CREATE OR REPLACE FUNCTION public.evo_claim_controller_command()
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, private
AS $function$
DECLARE
  claimed jsonb;
  controller_commands text[] := ARRAY[
    'codespaces_status','codespaces_start','codespaces_stop','codespaces_restart',
    'status','github_status','github_repositories','github_issues',
    'github_pulls','github_workflows','code_generate','code_repair',
    'engineering_task_create','engineering_task_get','engineering_task_transition',
    'engineering_task_attach','engineering_task_approve','engineering_task_finalize'
  ]::text[];
  retryable_reads text[] := ARRAY[
    'status','github_status','github_repositories','github_issues',
    'github_pulls','github_workflows','codespaces_status',
    'engineering_task_approve','engineering_task_finalize'
  ]::text[];
BEGIN
  -- Recover only hosted-controller leases. Browser commands remain in the
  -- persistent Codespace lane and non-read commands are never replayed blindly.
  WITH expired AS (
    UPDATE private.evo_control_commands
    SET status = CASE
          WHEN attempt_count >= max_attempts THEN 'dead_letter'
          WHEN command = ANY(retryable_reads) THEN 'queued'
          ELSE 'failed'
        END,
        available_at = CASE
          WHEN attempt_count < max_attempts AND command = ANY(retryable_reads)
          THEN now() + make_interval(secs => least(300, 5 * power(2, greatest(attempt_count - 1, 0))::integer))
          ELSE available_at
        END,
        lease_expires_at = NULL,
        dead_lettered_at = CASE WHEN attempt_count >= max_attempts THEN now() ELSE NULL END,
        error = left(CASE
          WHEN attempt_count >= max_attempts THEN 'Hosted worker lease expired; retry budget exhausted.'
          WHEN command = ANY(retryable_reads) THEN 'Hosted read-only command queued for retry after lease expiry.'
          ELSE 'Hosted worker lease expired; command was not replayed automatically.'
        END, 500),
        completed_at = CASE
          WHEN attempt_count >= max_attempts OR command <> ALL(retryable_reads) THEN now()
          ELSE NULL
        END
    WHERE status = 'running'
      AND command = ANY(controller_commands)
      AND coalesce(lease_expires_at, claimed_at + interval '2 minutes') < now()
    RETURNING id, status, attempt_count
  )
  INSERT INTO private.evo_control_command_events(command_id, event_type, attempt, details)
  SELECT id,
         CASE WHEN status = 'dead_letter' THEN 'dead_lettered'
              WHEN status = 'queued' THEN 'lease_recovered'
              ELSE 'failed' END,
         attempt_count,
         jsonb_build_object('reason', 'lease_expired', 'worker', 'hosted_controller')
  FROM expired;

  WITH next_command AS (
    SELECT id
    FROM private.evo_control_commands
    WHERE status = 'queued'
      AND available_at <= now()
      AND command = ANY(controller_commands)
    ORDER BY available_at ASC, created_at ASC
    FOR UPDATE SKIP LOCKED
    LIMIT 1
  )
  UPDATE private.evo_control_commands c
  SET status = 'running',
      claimed_at = now(),
      lease_expires_at = now() + interval '2 minutes',
      attempt_count = c.attempt_count + 1,
      error = NULL
  FROM next_command n
  WHERE c.id = n.id
  RETURNING to_jsonb(c) INTO claimed;

  IF claimed IS NOT NULL THEN
    INSERT INTO private.evo_control_command_events(command_id, event_type, attempt, details)
    VALUES ((claimed->>'id')::uuid, 'claimed', (claimed->>'attempt_count')::integer,
      jsonb_build_object('worker', 'hosted_controller'));
  END IF;

  RETURN claimed;
END;
$function$;

CREATE OR REPLACE FUNCTION public.evo_enqueue_engineering_finalize(p_task_id text)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, private, auth
AS $function$
DECLARE
  task_row private.evo_engineering_tasks;
  existing_id uuid;
  command_id uuid;
BEGIN
  IF coalesce(current_setting('request.jwt.claim.role', true), '') <> 'service_role' THEN
    RAISE EXCEPTION 'service role required' USING ERRCODE = '42501';
  END IF;
  IF p_task_id IS NULL OR p_task_id !~ '^[a-z0-9][a-z0-9-]{7,63}
REVOKE ALL ON FUNCTION public.evo_get_workspace_command(uuid) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.evo_claim_controller_command() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.evo_enqueue_workspace_command(text, jsonb) TO authenticated;
GRANT EXECUTE ON FUNCTION public.evo_get_workspace_command(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.evo_claim_controller_command() TO service_role;

REVOKE ALL ON FUNCTION public.evo_complete_command(uuid, jsonb, text, boolean) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.evo_complete_command(uuid, jsonb, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.evo_complete_command(uuid, jsonb, text, boolean) TO service_role;
GRANT EXECUTE ON FUNCTION public.evo_complete_command(uuid, jsonb, text) TO service_role;

COMMENT ON FUNCTION public.evo_enqueue_engineering_finalize(text) IS
  'Service-role-only idempotent enqueue for a task already in testing. Uses the task owner identity from the private task row and schedules bounded CI finalization attempts.';
COMMENT ON FUNCTION public.evo_claim_controller_command() IS
  'Service-role-only hosted E.V.O. lane. Claims engineering task creation, approval, commit-bound CI finalization, read-only GitHub and Codespaces lifecycle commands; never claims Codespace workspace filesystem/test commands.';
 THEN
    RAISE EXCEPTION 'valid engineering task ID required' USING ERRCODE = '22023';
  END IF;

  SELECT * INTO task_row
  FROM private.evo_engineering_tasks
  WHERE task_id = p_task_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'engineering task not found' USING ERRCODE = 'P0002';
  END IF;
  IF task_row.state = 'ready_for_review' THEN
    RETURN NULL;
  END IF;
  IF task_row.state <> 'testing' THEN
    RAISE EXCEPTION 'engineering task must be testing before CI finalization can be queued' USING ERRCODE = '22023';
  END IF;

  SELECT id INTO existing_id
  FROM private.evo_control_commands
  WHERE command = 'engineering_task_finalize'
    AND requested_by = task_row.requested_by
    AND payload->>'taskId' = p_task_id
  ORDER BY created_at DESC
  LIMIT 1;

  IF existing_id IS NOT NULL THEN
    RETURN existing_id;
  END IF;

  INSERT INTO private.evo_control_commands(
    command, payload, requested_by, max_attempts, available_at
  )
  VALUES (
    'engineering_task_finalize',
    jsonb_build_object('taskId', p_task_id),
    task_row.requested_by,
    5,
    now() + interval '15 seconds'
  )
  RETURNING id INTO command_id;

  RETURN command_id;
END;
$function$;

-- Finalization is idempotent after the task reaches ready_for_review. Approval
-- is also safe to retry because execution now reconciles deterministic branches
-- and persists an explicit execution checkpoint before advancing to testing.
CREATE OR REPLACE FUNCTION public.evo_complete_command(
  p_id uuid,
  p_result jsonb,
  p_error text,
  p_retryable boolean
)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, private
AS $function$
DECLARE
  command_name text;
  attempts integer;
  attempt_limit integer;
  safe_retry boolean;
  next_status text;
  changed integer;
  retry_delay integer;
BEGIN
  SELECT command, attempt_count, max_attempts
    INTO command_name, attempts, attempt_limit
  FROM private.evo_control_commands
  WHERE id = p_id AND status = 'running'
  FOR UPDATE;

  IF NOT FOUND THEN
    RETURN false;
  END IF;

  safe_retry := command_name = ANY(ARRAY[
    'status','inspect','github_status','github_repositories',
    'github_issues','github_pulls','github_workflows',
    'engineering_task_approve','engineering_task_finalize'
  ]::text[]);

  IF p_error IS NULL THEN
    next_status := 'completed';
    UPDATE private.evo_control_commands
    SET status = next_status,
        result = coalesce(p_result, '{}'::jsonb),
        error = NULL,
        completed_at = now(),
        lease_expires_at = NULL
    WHERE id = p_id AND status = 'running';
    INSERT INTO private.evo_control_command_events(command_id,event_type,attempt,details)
    VALUES (p_id,'completed',attempts,'{}'::jsonb);
  ELSIF p_retryable AND safe_retry AND attempts < attempt_limit THEN
    retry_delay := least(300, 5 * power(2, greatest(attempts - 1, 0))::integer);
    UPDATE private.evo_control_commands
    SET status = 'queued',
        result = NULL,
        error = left(p_error, 500),
        available_at = now() + make_interval(secs => retry_delay),
        completed_at = NULL,
        lease_expires_at = NULL
    WHERE id = p_id AND status = 'running';
    INSERT INTO private.evo_control_command_events(command_id,event_type,attempt,details)
    VALUES (p_id,'retry_scheduled',attempts,jsonb_build_object('delay_seconds',retry_delay));
  ELSE
    next_status := CASE WHEN p_retryable AND safe_retry AND attempts >= attempt_limit THEN 'dead_letter' ELSE 'failed' END;
    UPDATE private.evo_control_commands
    SET status = next_status,
        result = NULL,
        error = left(p_error, 500),
        completed_at = now(),
        lease_expires_at = NULL,
        dead_lettered_at = CASE WHEN next_status = 'dead_letter' THEN now() ELSE NULL END
    WHERE id = p_id AND status = 'running';
    INSERT INTO private.evo_control_command_events(command_id,event_type,attempt,details)
    VALUES (p_id,
      CASE WHEN next_status = 'dead_letter' THEN 'dead_lettered' ELSE 'failed' END,
      attempts,
      jsonb_build_object('retryable',p_retryable,'safe_retry',safe_retry));
  END IF;

  GET DIAGNOSTICS changed = ROW_COUNT;
  RETURN changed = 1;
END;
$function$;

CREATE OR REPLACE FUNCTION public.evo_complete_command(
  p_id uuid,
  p_result jsonb DEFAULT NULL,
  p_error text DEFAULT NULL
)
RETURNS boolean
LANGUAGE sql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $function$
  SELECT public.evo_complete_command(p_id, p_result, p_error, false);
$function$;

REVOKE ALL ON FUNCTION public.evo_enqueue_engineering_finalize(text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.evo_enqueue_engineering_finalize(text) TO service_role;
REVOKE ALL ON FUNCTION public.evo_enqueue_workspace_command(text, jsonb) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.evo_get_workspace_command(uuid) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.evo_claim_controller_command() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.evo_enqueue_workspace_command(text, jsonb) TO authenticated;
GRANT EXECUTE ON FUNCTION public.evo_get_workspace_command(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.evo_claim_controller_command() TO service_role;

COMMENT ON FUNCTION public.evo_claim_controller_command() IS
  'Service-role-only hosted E.V.O. lane. Claims engineering task creation, approval, commit-bound CI finalization, read-only GitHub and Codespaces lifecycle commands; never claims Codespace workspace filesystem/test commands.';
