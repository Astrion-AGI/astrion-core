-- Add bounded read-only research to the hosted E.V.O. controller lane.
-- This migration is staged only; do not apply to production until owner approval.

-- Admit the two fixed, owner-scoped Racing proposal commands to the
-- durable control queue. Preserve terminal-only handling for workspace
-- apply/test commands.
ALTER TABLE private.evo_control_commands
  DROP CONSTRAINT IF EXISTS evo_control_commands_command_check;

ALTER TABLE private.evo_control_commands
  ADD CONSTRAINT evo_control_commands_command_check
  CHECK (
    command = ANY (ARRAY[
      'start','status','stop','navigate','inspect','research','video_research','plan','prepare','execute',
      'github_status','github_repositories','github_issues','github_pulls','github_workflows',
      'workspace_status','workspace_read','workspace_apply','workspace_test',
      'code_generate','code_repair',
      'codespaces_status','codespaces_start','codespaces_stop','codespaces_restart',
      'browser_health',
      'engineering_task_create','engineering_task_get','engineering_task_read',
      'engineering_task_transition','engineering_task_attach','engineering_task_approve',
      'github_dispatch_racing_proposal','github_racing_proposal_status'
    ]::text[])
    OR (
      command = ANY (ARRAY['workspace_apply','workspace_test']::text[])
      AND status = ANY (ARRAY['completed','failed','dead_letter']::text[])
    )
  );

COMMENT ON CONSTRAINT evo_control_commands_command_check
  ON private.evo_control_commands IS
  'Finite E.V.O. command allowlist; workspace apply/test rows may persist only in terminal states.';


-- Keep research in the hosted controller lane, never in the Codespace workspace lane.
-- Route read-only browser navigation and inspection through the bounded
-- hosted controller. The Codespace lane remains the sole owner of workspace
-- filesystem and test commands.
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
    'navigate','inspect','research','video_research','plan','prepare','execute',
    'status','github_status','github_repositories','github_issues',
    'github_pulls','github_workflows','github_dispatch_racing_proposal',
    'github_racing_proposal_status','code_generate','code_repair',
    'engineering_task_create','engineering_task_get','engineering_task_read',
    'engineering_task_transition','engineering_task_attach','engineering_task_approve'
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
SET search_path = pg_catalog, private
AS $function$
DECLARE
  claimed jsonb;
  controller_commands text[] := ARRAY[
    'codespaces_status','codespaces_start','codespaces_stop','codespaces_restart',
    'navigate','inspect','research','video_research','plan','prepare','execute','status',
    'github_status','github_repositories','github_issues','github_pulls',
    'github_workflows','github_dispatch_racing_proposal','github_racing_proposal_status',
    'code_generate','code_repair','engineering_task_create','engineering_task_get',
    'engineering_task_transition','engineering_task_attach','engineering_task_approve'
  ]::text[];
  retryable_reads text[] := ARRAY[
    'inspect','status','github_status','github_repositories','github_issues',
    'github_pulls','github_workflows','github_racing_proposal_status','codespaces_status'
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

REVOKE ALL ON FUNCTION public.evo_claim_command() FROM PUBLIC,anon,authenticated;
REVOKE ALL ON FUNCTION public.evo_claim_controller_command() FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.evo_claim_command() TO service_role;
GRANT EXECUTE ON FUNCTION public.evo_claim_controller_command() TO service_role;

COMMENT ON FUNCTION public.evo_claim_command() IS
  'Service-role-only Codespace lane. Claims workspace filesystem and test commands only; browser, GitHub, planning, code-proposal, engineering-task and Codespaces lifecycle commands are hosted-controller-only.';
COMMENT ON FUNCTION public.evo_claim_controller_command() IS
  'Service-role-only hosted E.V.O. lane. Claims bounded browser navigation/inspection/planning, GitHub reads and Racing dispatch, engineering proposal records and Codespaces lifecycle commands; never claims workspace filesystem/test commands.';

