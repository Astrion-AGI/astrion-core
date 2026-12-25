-- Recover expired owner-approved engineering commands safely. The worker now
-- persists an execution checkpoint and reconciles deterministic task branches,
-- so replay after a lease timeout cannot create a second divergent task branch.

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
    'engineering_task_attach','engineering_task_approve'
  ]::text[];
  retryable_reads text[] := ARRAY[
    'status','github_status','github_repositories','github_issues',
    'github_pulls','github_workflows','codespaces_status','engineering_task_approve'
  ]::text[];
BEGIN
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
          WHEN command = ANY(retryable_reads) THEN 'Hosted worker lease expired; safe engineering command queued for retry.'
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

REVOKE ALL ON FUNCTION public.evo_claim_controller_command() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.evo_claim_controller_command() TO service_role;
