-- Phase 2: bind hosted controller command leases to a registered worker instance.
-- The legacy Codespace queue lane remains unchanged. The new hosted RPCs require
-- an online registered instance and a server-defined capability match.

ALTER TABLE private.evo_control_commands
  ADD COLUMN IF NOT EXISTS result jsonb;

ALTER TABLE private.evo_control_commands
  ADD COLUMN IF NOT EXISTS claimed_by_instance_id uuid
  REFERENCES private.evo_worker_instances(instance_id) ON DELETE SET NULL;

CREATE INDEX IF NOT EXISTS evo_control_commands_instance_lease_idx
  ON private.evo_control_commands (claimed_by_instance_id, lease_expires_at)
  WHERE status = 'running';

CREATE OR REPLACE FUNCTION public.evo_claim_controller_command(p_instance_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, private
AS $function$
DECLARE
  claimed jsonb;
  worker private.evo_worker_instances%ROWTYPE;
  command_capability text;
  controller_commands text[] := ARRAY[
    'navigate','inspect','research','status','codespaces_status','plan','prepare','execute',
    'github_status','github_repositories','github_issues','github_pulls','github_workflows',
    'github_racing_proposal_status','github_dispatch_racing_proposal','engineering_task_create','engineering_task_get',
    'engineering_task_transition','engineering_task_attach','engineering_task_coordinate_proposal',
    'engineering_task_approve','engineering_task_read','dmp_start','dmp_resume','dmp_status',
    'video_research','code_generate','code_repair',
    'workspace_status','workspace_read','workspace_test','workspace_apply'
  ]::text[];
  retryable_reads text[] := ARRAY[
    'navigate','inspect','research','status','codespaces_status','dmp_status','github_status','github_repositories',
    'github_issues','github_pulls','github_workflows','github_racing_proposal_status',
    'engineering_task_get','video_research','workspace_status','workspace_read'
  ]::text[];
  expired_count integer;
BEGIN
  IF coalesce(auth.role(), '') <> 'service_role' THEN
    RAISE EXCEPTION 'service role required' USING errcode = '42501';
  END IF;
  IF p_instance_id IS NULL THEN RAISE EXCEPTION 'worker instance ID required'; END IF;

  SELECT * INTO worker
  FROM private.evo_worker_instances
  WHERE instance_id = p_instance_id
    AND status IN ('online','degraded')
    AND lease_expires_at > now()
  FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'worker instance is not live'; END IF;

  -- Recover expired leases before applying the concurrency gate. A worker whose
  -- own lease expired must release its stale load slot before it can claim again.
  WITH expired AS (
    UPDATE private.evo_control_commands c
    SET status = CASE
          WHEN c.attempt_count >= c.max_attempts THEN 'dead_letter'
          WHEN c.command = ANY(retryable_reads) THEN 'queued'
          ELSE 'failed'
        END,
        available_at = CASE
          WHEN c.attempt_count < c.max_attempts AND c.command = ANY(retryable_reads)
          THEN now() + make_interval(secs => least(300,5 * power(2,greatest(c.attempt_count - 1,0))::integer))
          ELSE c.available_at
        END,
        lease_expires_at = NULL,
        dead_lettered_at = CASE WHEN c.attempt_count >= c.max_attempts THEN now() ELSE NULL END,
        error = left(CASE
          WHEN c.attempt_count >= c.max_attempts THEN 'Worker lease expired; retry budget exhausted.'
          WHEN c.command = ANY(retryable_reads) THEN 'Read-only command recovered after worker lease expiry.'
          ELSE 'Worker lease expired; command was not replayed.'
        END,500),
        completed_at = CASE
          WHEN c.attempt_count >= c.max_attempts OR c.command <> ALL(retryable_reads) THEN now()
          ELSE NULL
        END
    WHERE c.status='running'
      AND c.command = ANY(controller_commands)
      AND c.lease_expires_at < now()
    RETURNING c.id,c.status,c.attempt_count,c.claimed_by_instance_id
  ), event_log AS (
    INSERT INTO private.evo_control_command_events(command_id,event_type,attempt,details)
    SELECT id, CASE WHEN status='dead_letter' THEN 'dead_lettered'
                    WHEN status='queued' THEN 'lease_recovered' ELSE 'failed' END,
           attempt_count, jsonb_build_object('reason','instance_lease_expired')
    FROM expired
    RETURNING command_id
  ), released_load AS (
    UPDATE private.evo_worker_instances w
    SET current_load=greatest(0,w.current_load - expired_counts.amount),updated_at=now()
    FROM (
      SELECT claimed_by_instance_id,count(*)::integer AS amount
      FROM expired
      WHERE claimed_by_instance_id IS NOT NULL
      GROUP BY claimed_by_instance_id
    ) AS expired_counts
    WHERE w.instance_id=expired_counts.claimed_by_instance_id
    RETURNING w.instance_id
  )
  SELECT count(*) INTO expired_count FROM expired;

  SELECT * INTO worker
  FROM private.evo_worker_instances
  WHERE instance_id=p_instance_id;
  IF worker.current_load >= worker.max_concurrency THEN RETURN NULL; END IF;

  WITH next_command AS (
    SELECT c.id,c.command
    FROM private.evo_control_commands c
    WHERE c.status='queued'
      AND c.available_at <= now()
      AND c.command = ANY(controller_commands)
      AND EXISTS (
        SELECT 1
        FROM jsonb_array_elements_text(worker.capabilities) AS capability(value)
        WHERE capability.value = CASE
          WHEN c.command = 'navigate' THEN 'browser.navigate'
          WHEN c.command IN ('inspect','status') THEN 'browser.inspect'
          WHEN c.command = 'research' THEN 'web.research'
          WHEN c.command = 'video_research' THEN 'video.research'
          WHEN c.command = 'github_dispatch_racing_proposal' THEN 'engineering.dispatch'
          WHEN c.command LIKE 'github_%' OR c.command = 'codespaces_status' THEN 'github.read'
          WHEN c.command IN ('workspace_status','workspace_read') THEN 'workspace.read'
          WHEN c.command = 'workspace_test' THEN 'workspace.test'
          WHEN c.command = 'workspace_apply' THEN 'workspace.propose'
          ELSE 'engineering.dispatch'
        END
      )
    ORDER BY c.available_at ASC,c.created_at ASC
    FOR UPDATE SKIP LOCKED
    LIMIT 1
  )
  UPDATE private.evo_control_commands c
  SET status='running',
      claimed_at=now(),
      lease_expires_at=now()+interval '2 minutes',
      claimed_by_instance_id=p_instance_id,
      attempt_count=c.attempt_count+1,
      error=NULL
  FROM next_command n
  WHERE c.id=n.id
  RETURNING to_jsonb(c) INTO claimed;

  IF claimed IS NOT NULL THEN
    UPDATE private.evo_worker_instances
      SET current_load = least(max_concurrency,current_load+1), updated_at=now()
      WHERE instance_id=p_instance_id;
    INSERT INTO private.evo_control_command_events(command_id,event_type,attempt,details)
    VALUES ((claimed->>'id')::uuid,'claimed',(claimed->>'attempt_count')::integer,
      jsonb_build_object('worker_instance_id',p_instance_id,'worker_kind',worker.worker_kind));
  END IF;
  RETURN claimed;
END;
$function$;

CREATE OR REPLACE FUNCTION public.evo_heartbeat_controller_command(p_id uuid,p_instance_id uuid)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, private
AS $function$
DECLARE changed integer;
BEGIN
  IF coalesce(auth.role(), '') <> 'service_role' THEN
    RAISE EXCEPTION 'service role required' USING errcode = '42501';
  END IF;
  PERFORM 1 FROM private.evo_worker_instances
  WHERE instance_id=p_instance_id AND status IN ('online','degraded')
    AND lease_expires_at>now()
  FOR UPDATE;
  IF NOT FOUND THEN RETURN false; END IF;
  UPDATE private.evo_control_commands
  SET lease_expires_at=now()+interval '2 minutes'
  WHERE id=p_id AND status='running'
    AND claimed_by_instance_id=p_instance_id
    AND lease_expires_at>now();
  GET DIAGNOSTICS changed=ROW_COUNT;
  IF changed=1 THEN
    INSERT INTO private.evo_control_command_events(command_id,event_type,attempt,details)
    SELECT id,'lease_heartbeat',attempt_count,
      jsonb_build_object('worker_instance_id',p_instance_id,'lease_seconds',120)
    FROM private.evo_control_commands WHERE id=p_id;
  END IF;
  RETURN changed=1;
END;
$function$;

CREATE OR REPLACE FUNCTION public.evo_complete_controller_command(
  p_id uuid,p_instance_id uuid,p_result jsonb,p_error text,p_retryable boolean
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
  expired_count integer;
BEGIN
  IF coalesce(auth.role(), '') <> 'service_role' THEN
    RAISE EXCEPTION 'service role required' USING errcode = '42501';
  END IF;
  PERFORM 1 FROM private.evo_worker_instances
  WHERE instance_id=p_instance_id AND status IN ('online','degraded')
    AND lease_expires_at>now()
  FOR UPDATE;
  IF NOT FOUND THEN RETURN false; END IF;
  SELECT command,attempt_count,max_attempts
    INTO command_name,attempts,attempt_limit
  FROM private.evo_control_commands
  WHERE id=p_id AND status='running' AND claimed_by_instance_id=p_instance_id
    AND lease_expires_at > now()
  FOR UPDATE;
  IF NOT FOUND THEN RETURN false; END IF;

  safe_retry := command_name = ANY(ARRAY[
    'navigate','inspect','research','status','codespaces_status','dmp_status','github_status','github_repositories',
    'github_issues','github_pulls','github_workflows','github_racing_proposal_status',
    'engineering_task_get','video_research','workspace_status','workspace_read'
  ]::text[]);

  IF p_error IS NULL THEN
    UPDATE private.evo_control_commands
    SET status='completed',result=coalesce(p_result,'{}'::jsonb),error=NULL,
        completed_at=now(),lease_expires_at=NULL,claimed_by_instance_id=NULL
    WHERE id=p_id AND status='running' AND claimed_by_instance_id=p_instance_id;
    INSERT INTO private.evo_control_command_events(command_id,event_type,attempt,details)
      VALUES(p_id,'completed',attempts,jsonb_build_object('worker_instance_id',p_instance_id));
  ELSIF p_retryable AND safe_retry AND attempts<attempt_limit THEN
    retry_delay:=least(300,5*power(2,greatest(attempts-1,0))::integer);
    UPDATE private.evo_control_commands
    SET status='queued',result=NULL,error=left(p_error,500),
        available_at=now()+make_interval(secs=>retry_delay),
        completed_at=NULL,lease_expires_at=NULL,claimed_by_instance_id=NULL
    WHERE id=p_id AND status='running' AND claimed_by_instance_id=p_instance_id;
    INSERT INTO private.evo_control_command_events(command_id,event_type,attempt,details)
      VALUES(p_id,'retry_scheduled',attempts,
        jsonb_build_object('worker_instance_id',p_instance_id,'delay_seconds',retry_delay));
  ELSE
    next_status:=CASE WHEN p_retryable AND safe_retry AND attempts>=attempt_limit
                      THEN 'dead_letter' ELSE 'failed' END;
    UPDATE private.evo_control_commands
    SET status=next_status,result=NULL,error=left(p_error,500),
        completed_at=now(),lease_expires_at=NULL,claimed_by_instance_id=NULL,
        dead_lettered_at=CASE WHEN next_status='dead_letter' THEN now() ELSE NULL END
    WHERE id=p_id AND status='running' AND claimed_by_instance_id=p_instance_id;
    INSERT INTO private.evo_control_command_events(command_id,event_type,attempt,details)
      VALUES(p_id,CASE WHEN next_status='dead_letter' THEN 'dead_lettered' ELSE 'failed' END,
        attempts,jsonb_build_object('worker_instance_id',p_instance_id,'retryable',p_retryable));
  END IF;

  UPDATE private.evo_worker_instances
  SET current_load=greatest(0,current_load-1),updated_at=now()
  WHERE instance_id=p_instance_id;
  GET DIAGNOSTICS changed=ROW_COUNT;
  RETURN changed=1;
END;
$function$;

DROP FUNCTION IF EXISTS public.evo_claim_controller_command();
REVOKE ALL ON FUNCTION public.evo_claim_controller_command(uuid) FROM PUBLIC,anon,authenticated;
REVOKE ALL ON FUNCTION public.evo_heartbeat_controller_command(uuid,uuid) FROM PUBLIC,anon,authenticated;
REVOKE ALL ON FUNCTION public.evo_complete_controller_command(uuid,uuid,jsonb,text,boolean) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.evo_claim_controller_command(uuid) TO service_role;
GRANT EXECUTE ON FUNCTION public.evo_heartbeat_controller_command(uuid,uuid) TO service_role;
GRANT EXECUTE ON FUNCTION public.evo_complete_controller_command(uuid,uuid,jsonb,text,boolean) TO service_role;
