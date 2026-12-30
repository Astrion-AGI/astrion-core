-- Extend bounded recovery to idempotent public-read browser commands.
-- Mutating, lifecycle, approval and write commands remain non-retryable.
CREATE OR REPLACE FUNCTION public.evo_claim_controller_command()
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'pg_catalog', 'private'
AS $function$
DECLARE
  claimed jsonb;
  controller_commands text[] := ARRAY[
    'codespaces_status','codespaces_start','codespaces_stop','codespaces_restart',
    'navigate','inspect','research','plan','prepare','execute','status',
    'github_status','github_repositories','github_issues','github_pulls',
    'github_workflows','github_dispatch_racing_proposal','github_racing_proposal_status',
    'code_generate','code_repair','engineering_task_create','engineering_task_get',
    'engineering_task_transition','engineering_task_attach','engineering_task_approve','video_research'
  ]::text[];
  retryable_reads text[] := ARRAY[
    'inspect','status','github_status','github_repositories','github_issues',
    'github_pulls','github_workflows','github_racing_proposal_status','codespaces_status',
    'navigate','video_research'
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
          THEN now() + make_interval(secs => least(300,5 * power(2,greatest(attempt_count - 1,0))::integer))
          ELSE available_at
        END,
        lease_expires_at = NULL,
        dead_lettered_at = CASE WHEN attempt_count >= max_attempts THEN now() ELSE NULL END,
        error = left(CASE
          WHEN attempt_count >= max_attempts THEN 'Hosted worker lease expired; retry budget exhausted.'
          WHEN command = ANY(retryable_reads) THEN 'Hosted read-only command queued for retry after lease expiry.'
          ELSE 'Hosted worker lease expired; command was not replayed automatically.'
        END,500),
        completed_at = CASE
          WHEN attempt_count >= max_attempts OR command <> ALL(retryable_reads) THEN now()
          ELSE NULL
        END
    WHERE status = 'running'
      AND command = ANY(controller_commands)
      AND coalesce(lease_expires_at,claimed_at + interval '2 minutes') < now()
    RETURNING id,status,attempt_count
  )
  INSERT INTO private.evo_control_command_events(command_id,event_type,attempt,details)
  SELECT id,
         CASE WHEN status='dead_letter' THEN 'dead_lettered'
              WHEN status='queued' THEN 'lease_recovered'
              ELSE 'failed' END,
         attempt_count,
         jsonb_build_object('reason','lease_expired','worker','hosted_controller')
  FROM expired;

  WITH next_command AS (
    SELECT id
    FROM private.evo_control_commands
    WHERE status='queued'
      AND available_at <= now()
      AND command = ANY(controller_commands)
    ORDER BY available_at ASC,created_at ASC
    FOR UPDATE SKIP LOCKED
    LIMIT 1
  )
  UPDATE private.evo_control_commands c
  SET status='running',
      claimed_at=now(),
      lease_expires_at=now()+interval '2 minutes',
      attempt_count=c.attempt_count+1,
      error=NULL
  FROM next_command n
  WHERE c.id=n.id
  RETURNING to_jsonb(c) INTO claimed;

  IF claimed IS NOT NULL THEN
    INSERT INTO private.evo_control_command_events(command_id,event_type,attempt,details)
    VALUES ((claimed->>'id')::uuid,'claimed',(claimed->>'attempt_count')::integer,
            jsonb_build_object('worker','hosted_controller'));
  END IF;
  RETURN claimed;
END;
$function$;

CREATE OR REPLACE FUNCTION public.evo_complete_command(
  p_id uuid, p_result jsonb, p_error text, p_retryable boolean
)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'pg_catalog', 'private'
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
  SELECT command,attempt_count,max_attempts
    INTO command_name,attempts,attempt_limit
  FROM private.evo_control_commands
  WHERE id=p_id AND status='running'
  FOR UPDATE;
  IF NOT FOUND THEN RETURN false; END IF;

  safe_retry := command_name = ANY(ARRAY[
    'status','inspect','github_status','github_repositories','github_issues',
    'github_pulls','github_workflows','codespaces_status','github_racing_proposal_status',
    'navigate','video_research'
  ]::text[]);

  IF p_error IS NULL THEN
    next_status:='completed';
    UPDATE private.evo_control_commands
      SET status=next_status,result=coalesce(p_result,'{}'::jsonb),error=NULL,
          completed_at=now(),lease_expires_at=NULL
      WHERE id=p_id AND status='running';
    INSERT INTO private.evo_control_command_events(command_id,event_type,attempt,details)
      VALUES(p_id,'completed',attempts,'{}'::jsonb);
  ELSIF p_retryable AND safe_retry AND attempts<attempt_limit THEN
    retry_delay:=least(300,5*power(2,greatest(attempts-1,0))::integer);
    UPDATE private.evo_control_commands
      SET status='queued',result=NULL,error=left(p_error,500),
          available_at=now()+make_interval(secs=>retry_delay),
          completed_at=NULL,lease_expires_at=NULL
      WHERE id=p_id AND status='running';
    INSERT INTO private.evo_control_command_events(command_id,event_type,attempt,details)
      VALUES(p_id,'retry_scheduled',attempts,jsonb_build_object('delay_seconds',retry_delay));
  ELSE
    next_status:=CASE WHEN p_retryable AND safe_retry AND attempts>=attempt_limit
                      THEN 'dead_letter' ELSE 'failed' END;
    UPDATE private.evo_control_commands
      SET status=next_status,result=NULL,error=left(p_error,500),
          completed_at=now(),lease_expires_at=NULL,
          dead_lettered_at=CASE WHEN next_status='dead_letter' THEN now() ELSE NULL END
      WHERE id=p_id AND status='running';
    INSERT INTO private.evo_control_command_events(command_id,event_type,attempt,details)
      VALUES(p_id,CASE WHEN next_status='dead_letter' THEN 'dead_lettered' ELSE 'failed' END,
             attempts,jsonb_build_object('retryable',p_retryable,'safe_retry',safe_retry));
  END IF;
  GET DIAGNOSTICS changed=ROW_COUNT;
  RETURN changed=1;
END;
$function$;

-- Preserve the existing service-role-only execution boundary.
REVOKE ALL ON FUNCTION public.evo_claim_controller_command() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.evo_claim_controller_command() TO service_role;
REVOKE ALL ON FUNCTION public.evo_complete_command(uuid,jsonb,text,boolean) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.evo_complete_command(uuid,jsonb,text,boolean) TO service_role;
