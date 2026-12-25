-- Owner-scoped, metadata-only history for durable E.V.O. engineering tasks.
-- The service role must supply the authenticated owner UUID; the RPC never
-- returns proposal bodies, inspected source, approvals, or execution credentials.

CREATE OR REPLACE FUNCTION public.evo_list_engineering_tasks(
  p_owner_id uuid,
  p_limit integer DEFAULT 25
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, private, auth
AS $$
DECLARE
  result jsonb;
BEGIN
  IF coalesce(current_setting('request.jwt.claim.role', true), '') <> 'service_role' THEN
    RAISE EXCEPTION 'service role required' USING ERRCODE = '42501';
  END IF;
  IF p_owner_id IS NULL OR p_limit IS NULL OR p_limit < 1 OR p_limit > 50 THEN
    RAISE EXCEPTION 'valid owner and bounded task history limit required' USING ERRCODE = '22023';
  END IF;

  SELECT coalesce(jsonb_agg(item ORDER BY updated_at DESC), '[]'::jsonb)
    INTO result
  FROM (
    SELECT jsonb_build_object(
      'task_id', task_id,
      'objective', snapshot->>'objective',
      'repository', repository,
      'base_ref', base_ref,
      'state', state,
      'revision', revision,
      'proposal_hash', snapshot->>'proposalHash',
      'created_at', created_at,
      'updated_at', updated_at
    ) AS item, updated_at
    FROM private.evo_engineering_tasks
    WHERE requested_by = p_owner_id
    ORDER BY updated_at DESC
    LIMIT p_limit
  ) history;

  RETURN result;
END;
$$;

REVOKE ALL ON FUNCTION public.evo_list_engineering_tasks(uuid, integer) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.evo_list_engineering_tasks(uuid, integer) TO service_role;

ALTER TABLE private.evo_control_commands
  DROP CONSTRAINT IF EXISTS evo_control_commands_command_check;

ALTER TABLE private.evo_control_commands
  ADD CONSTRAINT evo_control_commands_command_check
  CHECK (command = ANY (ARRAY[
    'start','status','stop','navigate','inspect','plan','prepare','execute','browser_health',
    'github_status','github_repositories','github_issues','github_pulls','github_workflows',
    'workspace_status','workspace_read','workspace_apply','workspace_test',
    'code_generate','code_repair',
    'codespaces_status','codespaces_start','codespaces_stop','codespaces_restart',
    'engineering_task_create','engineering_task_get','engineering_task_transition',
    'engineering_task_attach','engineering_task_approve','engineering_task_list'
  ]::text[]));

CREATE OR REPLACE FUNCTION public.evo_enqueue_workspace_command(p_command text, p_payload jsonb DEFAULT '{}'::jsonb)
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
    RAISE EXCEPTION 'Authentication required.' USING ERRCODE = '42501';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.memberships WHERE user_id = caller AND role = 'owner') THEN
    RAISE EXCEPTION 'An ASTRION workspace membership is required.' USING ERRCODE = '42501';
  END IF;
  IF p_command <> ALL(ARRAY[
    'workspace_status','workspace_read','workspace_apply','workspace_test',
    'code_generate','code_repair',
    'codespaces_status','codespaces_start','codespaces_stop','codespaces_restart',
    'engineering_task_create','engineering_task_get','engineering_task_transition',
    'engineering_task_attach','engineering_task_approve','engineering_task_list'
  ]::text[]) THEN
    RAISE EXCEPTION 'Unsupported workspace command.' USING ERRCODE = '22023';
  END IF;
  IF p_payload IS NULL OR jsonb_typeof(p_payload) <> 'object' OR octet_length(p_payload::text) > 2000000 THEN
    RAISE EXCEPTION 'Workspace command payload is invalid or too large.' USING ERRCODE = '22023';
  END IF;
  IF p_command IN ('codespaces_status','codespaces_start','codespaces_stop','codespaces_restart') AND p_payload <> '{}'::jsonb THEN
    RAISE EXCEPTION 'Codespaces lifecycle commands accept no caller-supplied payload.' USING ERRCODE = '22023';
  END IF;
  IF p_command = 'engineering_task_list' AND (
    (p_payload ? 'limit' AND (
      jsonb_typeof(p_payload->'limit') <> 'number'
      OR (p_payload->>'limit')::numeric <> trunc((p_payload->>'limit')::numeric)
      OR (p_payload->>'limit')::numeric < 1
      OR (p_payload->>'limit')::numeric > 50
    ))
    OR (p_payload - 'limit') <> '{}'::jsonb
  ) THEN
    RAISE EXCEPTION 'Engineering task history accepts only a bounded limit.' USING ERRCODE = '22023';
  END IF;
  INSERT INTO private.evo_control_commands(command, payload, requested_by)
  VALUES (p_command, p_payload, caller)
  RETURNING id INTO new_id;
  RETURN new_id;
END;
$function$;

REVOKE ALL ON FUNCTION public.evo_enqueue_workspace_command(text, jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.evo_enqueue_workspace_command(text, jsonb) TO authenticated;

CREATE OR REPLACE FUNCTION public.evo_get_workspace_command(p_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, private, public
AS $function$
DECLARE
  caller uuid := auth.uid();
  command_row jsonb;
BEGIN
  IF caller IS NULL THEN
    RAISE EXCEPTION 'Authentication required.' USING ERRCODE = '42501';
  END IF;
  SELECT jsonb_build_object(
    'id', id, 'command', command, 'status', status, 'result', result,
    'error', error, 'created_at', created_at, 'completed_at', completed_at
  ) INTO command_row
  FROM private.evo_control_commands
  WHERE id = p_id
    AND requested_by = caller
    AND EXISTS (
      SELECT 1 FROM public.memberships
      WHERE user_id = caller AND role = 'owner'
    )
    AND command = ANY(ARRAY[
      'workspace_status','workspace_read','workspace_apply','workspace_test',
      'code_generate','code_repair',
      'codespaces_status','codespaces_start','codespaces_stop','codespaces_restart',
      'engineering_task_create','engineering_task_get','engineering_task_transition',
      'engineering_task_attach','engineering_task_approve','engineering_task_list'
    ]::text[]);
  RETURN command_row;
END;
$function$;

REVOKE ALL ON FUNCTION public.evo_get_workspace_command(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.evo_get_workspace_command(uuid) TO authenticated;


create or replace function public.evo_claim_command()
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, private
as $function$
declare
  claimed jsonb;
  lifecycle_commands text[] := array[
    'codespaces_status','codespaces_start','codespaces_stop','codespaces_restart'
  ]::text[];
  controller_commands text[] := array[
    'status','github_status','github_repositories','github_issues',
    'github_pulls','github_workflows','code_generate','code_repair',
    'engineering_task_create','engineering_task_get','engineering_task_transition',
    'engineering_task_attach','engineering_task_approve','engineering_task_list'
  ]::text[];
  retryable_reads text[] := array[
    'inspect'
  ]::text[];
begin
  -- Recover only Codespace-owned workspace and browser commands. The hosted
  -- controller recovers its own lifecycle, GitHub and engineering leases.
  with expired as (
    update private.evo_control_commands
    set status = case
          when attempt_count >= max_attempts then 'dead_letter'
          when command = any(retryable_reads) then 'queued'
          else 'failed'
        end,
        available_at = case
          when attempt_count < max_attempts and command = any(retryable_reads)
          then now() + make_interval(secs => least(300, 5 * power(2, greatest(attempt_count - 1, 0))::integer))
          else available_at
        end,
        lease_expires_at = null,
        dead_lettered_at = case when attempt_count >= max_attempts then now() else null end,
        error = left(case
          when attempt_count >= max_attempts then 'Codespace worker lease expired; retry budget exhausted.'
          when command = any(retryable_reads) then 'Codespace browser read lease expired; queued for retry.'
          else 'Codespace worker lease expired; command was not replayed automatically.'
        end, 500),
        completed_at = case
          when attempt_count >= max_attempts or command <> all(retryable_reads) then now()
          else null
        end
    where status = 'running'
      and command <> all(lifecycle_commands || controller_commands)
      and coalesce(lease_expires_at, claimed_at + interval '2 minutes') < now()
    returning id, status, attempt_count
  )
  insert into private.evo_control_command_events(command_id, event_type, attempt, details)
  select id,
         case when status = 'dead_letter' then 'dead_lettered'
              when status = 'queued' then 'lease_recovered'
              else 'failed' end,
         attempt_count,
         jsonb_build_object('reason', 'lease_expired', 'worker', 'codespace')
  from expired;

  with next_command as (
    select id
    from private.evo_control_commands
    where status = 'queued'
      and available_at <= now()
      and command <> all(lifecycle_commands || controller_commands)
    order by available_at asc, created_at asc
    for update skip locked
    limit 1
  )
  update private.evo_control_commands c
  set status = 'running',
      claimed_at = now(),
      lease_expires_at = now() + interval '2 minutes',
      attempt_count = c.attempt_count + 1,
      error = null
  from next_command n
  where c.id = n.id
  returning to_jsonb(c) into claimed;

  if claimed is not null then
    insert into private.evo_control_command_events(command_id, event_type, attempt, details)
    values ((claimed->>'id')::uuid, 'claimed', (claimed->>'attempt_count')::integer,
      jsonb_build_object('worker', 'codespace'));
  end if;

  return claimed;
end;
$function$;

-- Route task-history reads through the hosted controller. They are intentionally
-- excluded from automatic retries because the dashboard can safely request them again.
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
    'engineering_task_attach','engineering_task_approve','engineering_task_list'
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
