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
    'github_pulls','github_workflows','codespaces_status'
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

REVOKE ALL ON FUNCTION public.evo_enqueue_workspace_command(text, jsonb) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.evo_get_workspace_command(uuid) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.evo_claim_controller_command() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.evo_enqueue_workspace_command(text, jsonb) TO authenticated;
GRANT EXECUTE ON FUNCTION public.evo_get_workspace_command(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.evo_claim_controller_command() TO service_role;

COMMENT ON FUNCTION public.evo_claim_controller_command() IS
  'Service-role-only hosted E.V.O. lane. Claims engineering task creation, approval, commit-bound CI finalization, read-only GitHub and Codespaces lifecycle commands; never claims Codespace workspace filesystem/test commands.';
