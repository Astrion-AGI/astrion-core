-- Route owner-authorized DMP commands to the hosted controller.
-- The queue table has its own command allowlist. Updating RPC allowlists alone
-- would still make Postgres reject every DMP command at INSERT time.
BEGIN;
-- Retire any legacy Codespace write/test commands that were queued after
-- the earlier retirement migration was accidentally weakened by a later replacement.
UPDATE private.evo_control_commands
SET status = 'failed',
    completed_at = now(),
    lease_expires_at = NULL,
    error = 'Legacy Codespace write/test command retired; use hosted engineering tasks.'
WHERE command IN ('workspace_apply','workspace_test')
  AND status IN ('queued','running');

ALTER TABLE private.evo_control_commands
  DROP CONSTRAINT IF EXISTS evo_control_commands_command_check;

ALTER TABLE private.evo_control_commands
  ADD CONSTRAINT evo_control_commands_command_check
  CHECK (
    command = ANY (ARRAY[
      'start','status','stop','navigate','inspect','plan','prepare','execute',
      'github_status','github_repositories','github_issues','github_pulls','github_workflows',
      'workspace_status','workspace_read',
      'code_generate','code_repair',
      'codespaces_status','codespaces_start','codespaces_stop','codespaces_restart',
      'browser_health',
      'engineering_task_create','engineering_task_get','engineering_task_read',
      'engineering_task_transition','engineering_task_attach','engineering_task_approve',
      'github_dispatch_racing_proposal','github_racing_proposal_status',
      'research','video_research','dmp_start','dmp_resume','dmp_status'
    ]::text[])
    OR (
      command = ANY (ARRAY['workspace_apply','workspace_test']::text[])
      AND status = ANY (ARRAY['completed','failed','dead_letter']::text[])
    )
  );


-- Keep DMP commands out of the Codespace worker lane. This migration is staged
-- for review only; do not apply until migration reconciliation and backup gates pass.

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
    'navigate','inspect','plan','prepare','execute',
    'status','github_status','github_repositories','github_issues',
    'github_pulls','github_workflows','github_dispatch_racing_proposal',
    'github_racing_proposal_status','research','video_research','code_generate','code_repair',
    'engineering_task_create','engineering_task_get','engineering_task_read',
    'engineering_task_transition','engineering_task_attach','engineering_task_approve',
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
SET search_path = pg_catalog, private
AS $function$
DECLARE
  claimed jsonb;
  controller_commands text[] := ARRAY[
    'codespaces_status','codespaces_start','codespaces_stop','codespaces_restart',
    'navigate','inspect','plan','prepare','execute','status',
    'github_status','github_repositories','github_issues','github_pulls',
    'github_workflows','github_dispatch_racing_proposal','github_racing_proposal_status',
    'research','video_research','code_generate','code_repair','engineering_task_create','engineering_task_get',
    'engineering_task_read','engineering_task_transition','engineering_task_attach','engineering_task_approve',
    'dmp_start','dmp_resume','dmp_status'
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
    'code_generate','code_repair','engineering_task_create','engineering_task_get','engineering_task_read',
    'engineering_task_transition','engineering_task_attach','engineering_task_approve',
    'github_dispatch_racing_proposal','github_racing_proposal_status',
    'research','video_research','dmp_start','dmp_resume','dmp_status'
  ]::text[];
BEGIN
  IF caller IS NULL THEN
    RAISE EXCEPTION 'Authentication required.' USING errcode = '42501';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.memberships WHERE user_id = caller AND role = 'owner') THEN
    RAISE EXCEPTION 'An ASTRION workspace owner is required.' USING errcode = '42501';
  END IF;
  IF p_command <> ALL(ARRAY[
    'workspace_status','workspace_read',
    'code_generate','code_repair',
    'codespaces_status','codespaces_start','codespaces_stop','codespaces_restart','browser_health',
    'engineering_task_create','engineering_task_get','engineering_task_read','engineering_task_transition',
    'engineering_task_attach','engineering_task_approve',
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

  -- No implicit Codespaces wake: only an explicit owner lifecycle command may start it.

  INSERT INTO private.evo_control_commands(command, payload, requested_by)
  VALUES (p_command, p_payload, caller)
  RETURNING id INTO new_id;
  RETURN new_id;
END;
$function$;

CREATE OR REPLACE FUNCTION public.evo_authorize_hosted_worker_wake(p_command_id uuid)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public, private
AS $function$
DECLARE
  caller uuid := auth.uid();
  eligible boolean;
  controller_commands text[] := ARRAY[
    'codespaces_status','codespaces_start','codespaces_stop','codespaces_restart',
    'status','inspect','github_status','github_repositories','github_issues',
    'github_pulls','github_workflows','navigate','plan','prepare','execute',
    'code_generate','code_repair','engineering_task_create','engineering_task_get',
    'engineering_task_read','engineering_task_transition','engineering_task_attach',
    'engineering_task_approve',
    'dmp_start','dmp_resume','dmp_status'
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

REVOKE ALL ON FUNCTION public.evo_claim_command() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.evo_claim_controller_command() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.evo_enqueue_workspace_command(text, jsonb) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.evo_authorize_hosted_worker_wake(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.evo_claim_command() TO service_role;
GRANT EXECUTE ON FUNCTION public.evo_claim_controller_command() TO service_role;
GRANT EXECUTE ON FUNCTION public.evo_enqueue_workspace_command(text, jsonb) TO authenticated;
GRANT EXECUTE ON FUNCTION public.evo_authorize_hosted_worker_wake(uuid) TO authenticated;

COMMENT ON FUNCTION public.evo_claim_command() IS
  'Service-role-only Codespace lane. DMP, browser, GitHub, planning, proposal, engineering and lifecycle commands are excluded and belong to the hosted controller.';
COMMENT ON FUNCTION public.evo_claim_controller_command() IS
  'Service-role-only hosted E.V.O. lane. Claims bounded browser, GitHub, planning, engineering, Codespaces lifecycle and DMP commands; never claims Codespace workspace filesystem/test commands.';

COMMENT ON FUNCTION public.evo_enqueue_workspace_command(text, jsonb) IS
  'Owner-authenticated enqueue for hosted engineering and DMP commands. Codespace startup always requires an explicit owner lifecycle command; ordinary commands never insert a codespaces_start row.';

COMMIT;
