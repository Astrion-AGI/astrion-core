-- Restore commands removed by the later engineering-task allowlist replacement.
-- Preserve the hosted research lane and the staged DMP command lane while keeping
-- workspace apply/test rows terminal-only until an owner-approved apply/test cycle.
BEGIN;

ALTER TABLE private.evo_control_commands
  DROP CONSTRAINT IF EXISTS evo_control_commands_command_check;

ALTER TABLE private.evo_control_commands
  ADD CONSTRAINT evo_control_commands_command_check
  CHECK (
    command = ANY (ARRAY[
      'start','status','stop','navigate','inspect','research','video_research',
      'plan','prepare','execute',
      'github_status','github_repositories','github_issues','github_pulls','github_workflows',
      'workspace_status','workspace_read','workspace_apply','workspace_test',
      'code_generate','code_repair',
      'codespaces_status','codespaces_start','codespaces_stop','codespaces_restart',
      'browser_health',
      'engineering_task_create','engineering_task_get','engineering_task_read',
      'engineering_task_transition','engineering_task_attach',
      'engineering_task_coordinate_proposal','engineering_task_approve',
      'github_dispatch_racing_proposal','github_racing_proposal_status',
      'dmp_start','dmp_resume','dmp_status'
    ]::text[])
    OR (
      command = ANY (ARRAY['workspace_apply','workspace_test']::text[])
      AND status = ANY (ARRAY['completed','failed','dead_letter']::text[])
    )
  );


CREATE OR REPLACE FUNCTION public.evo_claim_command()
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'private'
AS $function$
DECLARE
  claimed jsonb;
  lifecycle_commands text[] := ARRAY[
    'codespaces_status','codespaces_start','codespaces_stop','codespaces_restart'
  ]::text[];
  controller_commands text[] := ARRAY[
    'navigate','inspect','plan','prepare','execute',
    'status','github_status','github_repositories','github_issues',
    'github_pulls','github_workflows','github_dispatch_racing_proposal',
    'github_racing_proposal_status','code_generate','code_repair',
    'engineering_task_create','engineering_task_get','engineering_task_read',
    'engineering_task_transition','engineering_task_attach','engineering_task_coordinate_proposal','engineering_task_approve',
    'research','video_research','dmp_start','dmp_resume','dmp_status'
  ]::text[];
BEGIN
  WITH expired AS (
    UPDATE private.evo_control_commands
    SET status = 'failed',
        lease_expires_at = NULL,
        error = 'Codespace worker lease expired; command was not replayed automatically.',
        completed_at = now()
    WHERE status = 'running'
      AND command <> ALL(lifecycle_commands || controller_commands)
      AND coalesce(lease_expires_at, claimed_at + interval '2 minutes') < now()
    RETURNING id, status, attempt_count
  )
  INSERT INTO private.evo_control_command_events(command_id,event_type,attempt,details)
  SELECT id,'failed',attempt_count,
         jsonb_build_object('reason','lease_expired','worker','codespace')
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
    INSERT INTO private.evo_control_command_events(command_id,event_type,attempt,details)
    VALUES ((claimed->>'id')::uuid,'claimed',(claimed->>'attempt_count')::integer,
            jsonb_build_object('worker','codespace'));
  END IF;
  RETURN claimed;
END;
$function$;

CREATE OR REPLACE FUNCTION public.evo_claim_controller_command()
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'private'
AS $function$
declare
  claimed jsonb;
  controller_commands text[] := array[
    'codespaces_status','codespaces_start','codespaces_stop','codespaces_restart',
    'navigate','inspect','plan','prepare','execute','status',
    'github_status','github_repositories','github_issues','github_pulls',
    'github_workflows','github_dispatch_racing_proposal','github_racing_proposal_status',
    'code_generate','code_repair','engineering_task_create','engineering_task_get',
    'engineering_task_read','engineering_task_transition','engineering_task_attach','engineering_task_coordinate_proposal',
    'engineering_task_approve','research','video_research','dmp_start','dmp_resume','dmp_status'
  ]::text[];
  retryable_reads text[] := array[
    'inspect','status','github_status','github_repositories','github_issues',
    'github_pulls','github_workflows','github_racing_proposal_status','codespaces_status'
  ]::text[];
begin
  with expired as (
    update private.evo_control_commands
    set status = case
          when attempt_count >= max_attempts then 'dead_letter'
          when command = any(retryable_reads) then 'queued'
          else 'failed'
        end,
        available_at = case
          when attempt_count < max_attempts and command = any(retryable_reads)
          then now() + make_interval(secs => least(300,5 * power(2,greatest(attempt_count - 1,0))::integer))
          else available_at
        end,
        lease_expires_at = null,
        dead_lettered_at = case when attempt_count >= max_attempts then now() else null end,
        error = left(case
          when attempt_count >= max_attempts then 'Hosted worker lease expired; retry budget exhausted.'
          when command = any(retryable_reads) then 'Hosted read-only command queued for retry after lease expiry.'
          else 'Hosted worker lease expired; command was not replayed automatically.'
        end,500),
        completed_at = case
          when attempt_count >= max_attempts or command <> all(retryable_reads) then now()
          else null
        end
    where status = 'running'
      and command = any(controller_commands)
      and coalesce(lease_expires_at,claimed_at + interval '2 minutes') < now()
    returning id,status,attempt_count
  )
  insert into private.evo_control_command_events(command_id,event_type,attempt,details)
  select id,
         case when status='dead_letter' then 'dead_lettered'
              when status='queued' then 'lease_recovered'
              else 'failed' end,
         attempt_count,
         jsonb_build_object('reason','lease_expired','worker','hosted_controller')
  from expired;

  with next_command as (
    select id
    from private.evo_control_commands
    where status='queued'
      and available_at <= now()
      and command = any(controller_commands)
    order by available_at asc,created_at asc
    for update skip locked
    limit 1
  )
  update private.evo_control_commands c
  set status='running',
      claimed_at=now(),
      lease_expires_at=now()+interval '2 minutes',
      attempt_count=c.attempt_count+1,
      error=null
  from next_command n
  where c.id=n.id
  returning to_jsonb(c) into claimed;

  if claimed is not null then
    insert into private.evo_control_command_events(command_id,event_type,attempt,details)
    values ((claimed->>'id')::uuid,'claimed',(claimed->>'attempt_count')::integer,
            jsonb_build_object('worker','hosted_controller'));
  end if;
  return claimed;
end;
$function$;

CREATE OR REPLACE FUNCTION public.evo_authorize_hosted_worker_wake(p_command_id uuid)
 RETURNS boolean
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public', 'private'
AS $function$
DECLARE
  caller uuid := auth.uid();
  eligible boolean;
  controller_commands text[] := ARRAY[
    'codespaces_status','codespaces_start','codespaces_stop','codespaces_restart',
    'status','inspect','github_status','github_repositories','github_issues',
    'github_pulls','github_workflows','navigate','plan','prepare','execute',
    'code_generate','code_repair','engineering_task_create','engineering_task_get',
    'engineering_task_read','engineering_task_transition','engineering_task_attach','engineering_task_coordinate_proposal',
    'engineering_task_approve','research','video_research','dmp_start','dmp_resume','dmp_status'
  ]::text[];
BEGIN
  IF caller IS NULL THEN
    RAISE EXCEPTION 'Authentication required.' USING errcode = '42501';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM public.memberships
    WHERE user_id = caller AND role = 'owner'
  ) THEN
    RAISE EXCEPTION 'An ASTRION workspace owner is required.' USING errcode = '42501';
  END IF;

  SELECT true INTO eligible
  FROM private.evo_control_commands
  WHERE id = p_command_id
    AND requested_by = caller
    AND status = 'queued'
    AND command = ANY(controller_commands);

  RETURN coalesce(eligible, false);
END;
$function$;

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
BEGIN
  IF caller IS NULL THEN
    RAISE EXCEPTION 'Authentication required.' USING errcode = '42501';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM public.memberships
    WHERE user_id = caller AND role = 'owner'
  ) THEN
    RAISE EXCEPTION 'An ASTRION workspace owner is required.' USING errcode = '42501';
  END IF;
  IF p_command <> ALL(ARRAY[
    'workspace_status','workspace_read',
    'code_generate','code_repair',
    'codespaces_status','codespaces_start','codespaces_stop','codespaces_restart',
    'browser_health',
    'engineering_task_create','engineering_task_get','engineering_task_read',
    'engineering_task_transition','engineering_task_attach','engineering_task_approve',
    'github_dispatch_racing_proposal','github_racing_proposal_status',
    'research','video_research','dmp_start','dmp_resume','dmp_status'
  ]::text[]) THEN
    RAISE EXCEPTION 'Unsupported workspace command.' USING errcode = '22023';
  END IF;
  IF p_payload IS NULL OR jsonb_typeof(p_payload) <> 'object' OR octet_length(p_payload::text) > 2000000 THEN
    RAISE EXCEPTION 'Workspace command payload is invalid or too large.' USING errcode = '22023';
  END IF;
  IF p_command IN ('codespaces_status','codespaces_start','codespaces_stop','codespaces_restart','browser_health')
     AND p_payload <> '{}'::jsonb THEN
    RAISE EXCEPTION 'Codespaces lifecycle and browser health commands accept no caller-supplied payload.' USING errcode = '22023';
  END IF;

  -- No implicit Codespaces wake. Only an explicit owner lifecycle command may start it.
  INSERT INTO private.evo_control_commands(command, payload, requested_by)
  VALUES (p_command, p_payload, caller)
  RETURNING id INTO new_id;
  RETURN new_id;
END;
$function$;

REVOKE ALL ON FUNCTION public.evo_claim_command() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.evo_claim_controller_command() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.evo_enqueue_workspace_command(text, jsonb) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.evo_authorize_hosted_worker_wake(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.evo_claim_command() TO service_role;
GRANT EXECUTE ON FUNCTION public.evo_claim_controller_command() TO service_role;
GRANT EXECUTE ON FUNCTION public.evo_enqueue_workspace_command(text, jsonb) TO authenticated;
GRANT EXECUTE ON FUNCTION public.evo_authorize_hosted_worker_wake(uuid) TO authenticated;

COMMENT ON FUNCTION public.evo_claim_command() IS
  'Service-role-only Codespace lane. Hosted research, video, GitHub, planning, engineering and DMP commands are excluded.';
COMMENT ON FUNCTION public.evo_claim_controller_command() IS
  'Service-role-only hosted E.V.O. lane. Claims owner-authorized hosted commands and never claims Codespace workspace or browser-health commands.';
COMMENT ON FUNCTION public.evo_enqueue_workspace_command(text, jsonb) IS
  'Owner-authenticated command enqueue with no implicit Codespaces start; only an explicit owner lifecycle command may start the Codespace.';
COMMENT ON FUNCTION public.evo_authorize_hosted_worker_wake(uuid) IS
  'Owner-scoped one-shot authorization for hosted controller commands; Codespace-only browser_health is excluded.';

COMMENT ON CONSTRAINT evo_control_commands_command_check
  ON private.evo_control_commands IS
  'Finite E.V.O. command allowlist; hosted research and DMP commands are retained; workspace apply/test rows may persist only in terminal states.';

COMMIT;
