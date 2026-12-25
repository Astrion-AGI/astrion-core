-- Add an internal, idempotent CI-finalization enqueue. It reuses the existing
-- owner-approved engineering command lane with phase=finalize, so no new public
-- queue command or broader client permissions are introduced.

CREATE OR REPLACE FUNCTION public.evo_enqueue_engineering_finalize(p_task_id text)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, private
AS $function$
DECLARE
  task_row private.evo_engineering_tasks;
  existing_id uuid;
  command_id uuid;
  proposal_hash text;
BEGIN
  IF coalesce(current_setting('request.jwt.claim.role', true), '') <> 'service_role' THEN
    RAISE EXCEPTION 'service role required' USING ERRCODE = '42501';
  END IF;
  IF p_task_id IS NULL OR length(p_task_id) < 8 OR length(p_task_id) > 64
     OR p_task_id !~ '^[a-z0-9][a-z0-9-]+$' THEN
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

  proposal_hash := task_row.snapshot->>'proposalHash';
  IF proposal_hash IS NULL OR proposal_hash !~ '^[a-f0-9]{64}$' THEN
    RAISE EXCEPTION 'engineering task has no valid proposal hash' USING ERRCODE = '22023';
  END IF;

  SELECT id INTO existing_id
  FROM private.evo_control_commands
  WHERE command = 'engineering_task_approve'
    AND requested_by = task_row.requested_by
    AND payload->>'taskId' = p_task_id
    AND payload->>'phase' = 'finalize'
    AND status IN ('queued','running')
  ORDER BY created_at DESC
  LIMIT 1;

  IF existing_id IS NOT NULL THEN
    RETURN existing_id;
  END IF;

  INSERT INTO private.evo_control_commands(
    command, payload, requested_by, max_attempts, available_at
  )
  VALUES (
    'engineering_task_approve',
    jsonb_build_object('taskId', p_task_id, 'taskHash', proposal_hash, 'phase', 'finalize'),
    task_row.requested_by,
    5,
    now() + interval '15 seconds'
  )
  RETURNING id INTO command_id;

  RETURN command_id;
END;
$function$;

-- Exact approval commands are safe to retry after transient failures because
-- the executor reconciles deterministic task branches and persists checkpoints.
-- The finalize phase is idempotent once the task reaches ready_for_review.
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
    'github_issues','github_pulls','github_workflows','engineering_task_approve'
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
REVOKE ALL ON FUNCTION public.evo_complete_command(uuid, jsonb, text, boolean) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.evo_complete_command(uuid, jsonb, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.evo_complete_command(uuid, jsonb, text, boolean) TO service_role;
GRANT EXECUTE ON FUNCTION public.evo_complete_command(uuid, jsonb, text) TO service_role;

COMMENT ON FUNCTION public.evo_enqueue_engineering_finalize(text) IS
  'Service-role-only idempotent enqueue for CI finalization, reusing the existing owner-approved engineering queue lane.';
