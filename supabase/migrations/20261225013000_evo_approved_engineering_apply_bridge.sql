-- Atomic owner-approved engineering apply handoff.
-- The authenticated owner never supplies a workspace_apply envelope. A service-role
-- controller may enqueue only after the exact task approval has been consumed.

-- Enforce one-time grant uniqueness even across different task rows.
CREATE UNIQUE INDEX IF NOT EXISTS evo_control_commands_workspace_apply_nonce_idx
  ON private.evo_control_commands ((payload->'approval'->>'nonce'))
  WHERE command = 'workspace_apply';

CREATE OR REPLACE FUNCTION public.evo_enqueue_approved_engineering_apply(
  p_task_id text,
  p_expected_revision integer,
  p_snapshot jsonb,
  p_grant jsonb
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, private, auth
AS $function$
DECLARE
  v_task private.evo_engineering_tasks;
  v_event jsonb;
  v_approval_event jsonb;
  v_command_id uuid;
  v_owner uuid;
  v_revision integer;
  v_expiry bigint;
BEGIN
  IF coalesce(auth.role(), '') <> 'service_role' THEN
    RAISE EXCEPTION 'service role required' USING ERRCODE = '42501';
  END IF;
  IF coalesce(p_task_id, '') !~ '^[a-z0-9][a-z0-9-]{7,63}
    RAISE EXCEPTION 'invalid approved engineering task handoff' USING ERRCODE = '22023';
  END IF;

  SELECT * INTO v_task
  FROM private.evo_engineering_tasks
  WHERE task_id = p_task_id
  FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'engineering task not found' USING ERRCODE = 'P0002';
  END IF;

  v_owner := v_task.requested_by;
  v_revision := coalesce((p_snapshot->>'revision')::integer, -1);
  v_event := p_snapshot->'events'->(jsonb_array_length(p_snapshot->'events') - 1);
  v_approval_event := p_snapshot->'events'->(jsonb_array_length(p_snapshot->'events') - 2);
  v_expiry := (p_grant->>'expiresAt')::bigint;

  IF v_task.state <> 'awaiting_approval'
     OR v_task.revision <> p_expected_revision
     OR p_snapshot->>'taskId' IS DISTINCT FROM p_task_id
     OR p_snapshot->>'requestedBy' IS DISTINCT FROM v_owner::text
     OR p_snapshot->>'state' IS DISTINCT FROM 'executing'
     OR v_revision IS DISTINCT FROM p_expected_revision + 2
     OR (v_approval_event->>'revision')::integer IS DISTINCT FROM p_expected_revision + 1
     OR v_approval_event->>'from' IS DISTINCT FROM 'awaiting_approval'
     OR v_approval_event->>'to' IS DISTINCT FROM 'awaiting_approval'
     OR (v_event->>'revision')::integer IS DISTINCT FROM v_revision
     OR v_event->>'from' IS DISTINCT FROM 'awaiting_approval'
     OR v_event->>'to' IS DISTINCT FROM 'executing'
     OR p_snapshot->>'proposalHash' IS DISTINCT FROM v_task.snapshot->>'proposalHash'
     OR p_snapshot->'proposal' IS DISTINCT FROM v_task.snapshot->'proposal'
     OR p_snapshot->>'executionBaseSha' IS DISTINCT FROM v_task.snapshot->>'executionBaseSha'
     OR p_snapshot->>'executionBranch' IS DISTINCT FROM v_task.snapshot->>'executionBranch'
     OR p_grant->>'taskId' IS DISTINCT FROM p_task_id
     OR p_grant->>'taskHash' IS DISTINCT FROM p_snapshot->>'proposalHash'
     OR p_snapshot->'executionGrant' IS DISTINCT FROM p_grant
     OR p_grant->>'approvedBy' IS DISTINCT FROM v_owner::text
     OR p_grant->>'baseSha' IS DISTINCT FROM p_snapshot->>'executionBaseSha'
     OR p_grant->>'branch' IS DISTINCT FROM p_snapshot->>'executionBranch'
     OR p_grant->>'branch' IS DISTINCT FROM ('evo/task-' || p_task_id)
     OR coalesce(p_grant->>'baseSha', '') !~ '^[a-f0-9]{40} (extract(epoch FROM clock_timestamp()) * 1000)::bigint
     OR v_expiry > (extract(epoch FROM clock_timestamp()) * 1000)::bigint + 900000
     OR NOT EXISTS (
       SELECT 1
       FROM jsonb_array_elements(p_snapshot->'approvals') a
       WHERE a->>'scope' = 'exact-code-task'
         AND a->>'approvedBy' = v_owner::text
         AND a->>'taskHash' = p_snapshot->>'proposalHash'
         AND a->>'consumed' = 'true'
         AND (a->>'expiresAt')::bigint = v_expiry
     ) THEN
    RAISE EXCEPTION 'owner approval, task revision, proposal or execution grant mismatch' USING ERRCODE = '42501';
  END IF;

  INSERT INTO private.evo_control_commands(command, payload, requested_by)
  VALUES (
    'workspace_apply',
    jsonb_build_object(
      'taskId', p_task_id,
      'task', p_snapshot->'proposal',
      'approval', p_grant
    ),
    v_owner
  )
  RETURNING id INTO v_command_id;

  UPDATE private.evo_engineering_tasks
     SET state = 'executing',
         revision = v_revision,
         snapshot = p_snapshot,
         updated_at = now(),
         last_error = NULL
   WHERE task_id = p_task_id AND revision = p_expected_revision;

  INSERT INTO private.evo_engineering_task_events(task_id, revision, event)
  VALUES (p_task_id, p_expected_revision + 1, v_approval_event),
         (p_task_id, v_revision, v_event);

  RETURN jsonb_build_object(
    'taskId', p_task_id,
    'requested_by', v_owner,
    'state', 'executing',
    'revision', v_revision,
    'snapshot', p_snapshot,
    'command_id', v_command_id
  );
END;
$function$;

REVOKE ALL ON FUNCTION public.evo_enqueue_approved_engineering_apply(text, integer, jsonb, jsonb) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.evo_enqueue_approved_engineering_apply(text, integer, jsonb, jsonb) TO service_role;

-- Block caller-manufactured workspace_apply envelopes. The bridge above is the
-- only supported way to enqueue that non-idempotent filesystem write command.
CREATE OR REPLACE FUNCTION public.evo_enqueue_workspace_command(p_command text, p_payload jsonb DEFAULT '{}'::jsonb)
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
    'engineering_task_transition','engineering_task_attach','engineering_task_approve'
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
    'engineering_task_create','engineering_task_get','engineering_task_transition',
    'engineering_task_attach','engineering_task_approve'
  ]::text[]) THEN
    RAISE EXCEPTION 'Unsupported workspace command.' USING ERRCODE = '22023';
  END IF;
  IF p_command = 'workspace_apply' THEN
    RAISE EXCEPTION 'workspace_apply can only be enqueued by the approved engineering-task bridge.' USING ERRCODE = '42501';
  END IF;
  IF p_payload IS NULL OR jsonb_typeof(p_payload) <> 'object' OR octet_length(p_payload::text) > 2000000 THEN
    RAISE EXCEPTION 'Workspace command payload is invalid or too large.' USING ERRCODE = '22023';
  END IF;
  IF p_command IN ('codespaces_status','codespaces_start','codespaces_stop','codespaces_restart')
     AND p_payload <> '{}'::jsonb THEN
    RAISE EXCEPTION 'Codespaces lifecycle commands accept no caller-supplied payload.' USING ERRCODE = '22023';
  END IF;
  IF p_command NOT IN ('codespaces_status','codespaces_start','codespaces_stop','codespaces_restart')
     AND p_command <> ALL(hosted_commands)
     AND NOT EXISTS (
       SELECT 1 FROM private.evo_control_commands
       WHERE requested_by = caller AND command = 'codespaces_start' AND status IN ('queued','running')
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

REVOKE ALL ON FUNCTION public.evo_enqueue_workspace_command(text, jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.evo_enqueue_workspace_command(text, jsonb) TO authenticated;

-- Workspace apply may include worktree creation and test execution. Give this
-- single command a longer bounded lease; other commands keep the two-minute lease.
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
    'engineering_task_attach','engineering_task_approve'
  ]::text[];
  retryable_reads text[] := ARRAY['inspect']::text[];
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
      lease_expires_at = now() + CASE WHEN c.command = 'workspace_apply' THEN interval '10 minutes' ELSE interval '2 minutes' END,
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

REVOKE ALL ON FUNCTION public.evo_claim_command() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.evo_claim_command() TO service_role;

     OR coalesce(p_grant->>'nonce', '') !~ '^[a-f0-9]{32} (extract(epoch FROM clock_timestamp()) * 1000)::bigint
     OR v_expiry > (extract(epoch FROM clock_timestamp()) * 1000)::bigint + 900000
     OR NOT EXISTS (
       SELECT 1
       FROM jsonb_array_elements(p_snapshot->'approvals') a
       WHERE a->>'scope' = 'exact-code-task'
         AND a->>'approvedBy' = v_owner::text
         AND a->>'taskHash' = p_snapshot->>'proposalHash'
         AND a->>'consumed' = 'true'
         AND (a->>'expiresAt')::bigint = v_expiry
     ) THEN
    RAISE EXCEPTION 'owner approval, task revision, proposal or execution grant mismatch' USING ERRCODE = '42501';
  END IF;

  INSERT INTO private.evo_control_commands(command, payload, requested_by)
  VALUES (
    'workspace_apply',
    jsonb_build_object(
      'taskId', p_task_id,
      'task', p_snapshot->'proposal',
      'approval', p_grant
    ),
    v_owner
  )
  RETURNING id INTO v_command_id;

  UPDATE private.evo_engineering_tasks
     SET state = 'executing',
         revision = v_revision,
         snapshot = p_snapshot,
         updated_at = now(),
         last_error = NULL
   WHERE task_id = p_task_id AND revision = p_expected_revision;

  INSERT INTO private.evo_engineering_task_events(task_id, revision, event)
  VALUES (p_task_id, v_revision, v_event);

  RETURN jsonb_build_object(
    'taskId', p_task_id,
    'requested_by', v_owner,
    'state', 'executing',
    'revision', v_revision,
    'snapshot', p_snapshot,
    'command_id', v_command_id
  );
END;
$function$;

REVOKE ALL ON FUNCTION public.evo_enqueue_approved_engineering_apply(text, integer, jsonb, jsonb) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.evo_enqueue_approved_engineering_apply(text, integer, jsonb, jsonb) TO service_role;

-- Block caller-manufactured workspace_apply envelopes. The bridge above is the
-- only supported way to enqueue that non-idempotent filesystem write command.
CREATE OR REPLACE FUNCTION public.evo_enqueue_workspace_command(p_command text, p_payload jsonb DEFAULT '{}'::jsonb)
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
    'engineering_task_transition','engineering_task_attach','engineering_task_approve'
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
    'engineering_task_create','engineering_task_get','engineering_task_transition',
    'engineering_task_attach','engineering_task_approve'
  ]::text[]) THEN
    RAISE EXCEPTION 'Unsupported workspace command.' USING ERRCODE = '22023';
  END IF;
  IF p_command = 'workspace_apply' THEN
    RAISE EXCEPTION 'workspace_apply can only be enqueued by the approved engineering-task bridge.' USING ERRCODE = '42501';
  END IF;
  IF p_payload IS NULL OR jsonb_typeof(p_payload) <> 'object' OR octet_length(p_payload::text) > 2000000 THEN
    RAISE EXCEPTION 'Workspace command payload is invalid or too large.' USING ERRCODE = '22023';
  END IF;
  IF p_command IN ('codespaces_status','codespaces_start','codespaces_stop','codespaces_restart')
     AND p_payload <> '{}'::jsonb THEN
    RAISE EXCEPTION 'Codespaces lifecycle commands accept no caller-supplied payload.' USING ERRCODE = '22023';
  END IF;
  IF p_command NOT IN ('codespaces_status','codespaces_start','codespaces_stop','codespaces_restart')
     AND p_command <> ALL(hosted_commands)
     AND NOT EXISTS (
       SELECT 1 FROM private.evo_control_commands
       WHERE requested_by = caller AND command = 'codespaces_start' AND status IN ('queued','running')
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

REVOKE ALL ON FUNCTION public.evo_enqueue_workspace_command(text, jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.evo_enqueue_workspace_command(text, jsonb) TO authenticated;

-- Workspace apply may include worktree creation and test execution. Give this
-- single command a longer bounded lease; other commands keep the two-minute lease.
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
    'engineering_task_attach','engineering_task_approve'
  ]::text[];
  retryable_reads text[] := ARRAY['inspect']::text[];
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
      lease_expires_at = now() + CASE WHEN c.command = 'workspace_apply' THEN interval '10 minutes' ELSE interval '2 minutes' END,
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

REVOKE ALL ON FUNCTION public.evo_claim_command() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.evo_claim_command() TO service_role;

     OR v_expiry IS NULL
     OR v_expiry <= (extract(epoch FROM clock_timestamp()) * 1000)::bigint
     OR v_expiry > (extract(epoch FROM clock_timestamp()) * 1000)::bigint + 900000
     OR NOT EXISTS (
       SELECT 1
       FROM jsonb_array_elements(p_snapshot->'approvals') a
       WHERE a->>'scope' = 'exact-code-task'
         AND a->>'approvedBy' = v_owner::text
         AND a->>'taskHash' = p_snapshot->>'proposalHash'
         AND a->>'consumed' = 'true'
         AND (a->>'expiresAt')::bigint = v_expiry
     ) THEN
    RAISE EXCEPTION 'owner approval, task revision, proposal or execution grant mismatch' USING ERRCODE = '42501';
  END IF;

  INSERT INTO private.evo_control_commands(command, payload, requested_by)
  VALUES (
    'workspace_apply',
    jsonb_build_object(
      'taskId', p_task_id,
      'task', p_snapshot->'proposal',
      'approval', p_grant
    ),
    v_owner
  )
  RETURNING id INTO v_command_id;

  UPDATE private.evo_engineering_tasks
     SET state = 'executing',
         revision = v_revision,
         snapshot = p_snapshot,
         updated_at = now(),
         last_error = NULL
   WHERE task_id = p_task_id AND revision = p_expected_revision;

  INSERT INTO private.evo_engineering_task_events(task_id, revision, event)
  VALUES (p_task_id, v_revision, v_event);

  RETURN jsonb_build_object(
    'taskId', p_task_id,
    'requested_by', v_owner,
    'state', 'executing',
    'revision', v_revision,
    'snapshot', p_snapshot,
    'command_id', v_command_id
  );
END;
$function$;

REVOKE ALL ON FUNCTION public.evo_enqueue_approved_engineering_apply(text, integer, jsonb, jsonb) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.evo_enqueue_approved_engineering_apply(text, integer, jsonb, jsonb) TO service_role;

-- Block caller-manufactured workspace_apply envelopes. The bridge above is the
-- only supported way to enqueue that non-idempotent filesystem write command.
CREATE OR REPLACE FUNCTION public.evo_enqueue_workspace_command(p_command text, p_payload jsonb DEFAULT '{}'::jsonb)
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
    'engineering_task_transition','engineering_task_attach','engineering_task_approve'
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
    'engineering_task_create','engineering_task_get','engineering_task_transition',
    'engineering_task_attach','engineering_task_approve'
  ]::text[]) THEN
    RAISE EXCEPTION 'Unsupported workspace command.' USING ERRCODE = '22023';
  END IF;
  IF p_command = 'workspace_apply' THEN
    RAISE EXCEPTION 'workspace_apply can only be enqueued by the approved engineering-task bridge.' USING ERRCODE = '42501';
  END IF;
  IF p_payload IS NULL OR jsonb_typeof(p_payload) <> 'object' OR octet_length(p_payload::text) > 2000000 THEN
    RAISE EXCEPTION 'Workspace command payload is invalid or too large.' USING ERRCODE = '22023';
  END IF;
  IF p_command IN ('codespaces_status','codespaces_start','codespaces_stop','codespaces_restart')
     AND p_payload <> '{}'::jsonb THEN
    RAISE EXCEPTION 'Codespaces lifecycle commands accept no caller-supplied payload.' USING ERRCODE = '22023';
  END IF;
  IF p_command NOT IN ('codespaces_status','codespaces_start','codespaces_stop','codespaces_restart')
     AND p_command <> ALL(hosted_commands)
     AND NOT EXISTS (
       SELECT 1 FROM private.evo_control_commands
       WHERE requested_by = caller AND command = 'codespaces_start' AND status IN ('queued','running')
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

REVOKE ALL ON FUNCTION public.evo_enqueue_workspace_command(text, jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.evo_enqueue_workspace_command(text, jsonb) TO authenticated;

-- Workspace apply may include worktree creation and test execution. Give this
-- single command a longer bounded lease; other commands keep the two-minute lease.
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
    'engineering_task_attach','engineering_task_approve'
  ]::text[];
  retryable_reads text[] := ARRAY['inspect']::text[];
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
      lease_expires_at = now() + CASE WHEN c.command = 'workspace_apply' THEN interval '10 minutes' ELSE interval '2 minutes' END,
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

REVOKE ALL ON FUNCTION public.evo_claim_command() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.evo_claim_command() TO service_role;

     OR coalesce(jsonb_typeof(p_snapshot), '') <> 'object'
     OR coalesce(jsonb_typeof(p_grant), '') <> 'object'
     OR coalesce(jsonb_typeof(p_snapshot->'proposal'), '') <> 'object'
     OR coalesce(jsonb_typeof(p_snapshot->'approvals'), '') <> 'array'
     OR coalesce(jsonb_typeof(p_snapshot->'events'), '') <> 'array'
     OR coalesce(jsonb_array_length(p_snapshot->'events'), 0) < 2 THEN
    RAISE EXCEPTION 'invalid approved engineering task handoff' USING ERRCODE = '22023';
  END IF;

  SELECT * INTO v_task
  FROM private.evo_engineering_tasks
  WHERE task_id = p_task_id
  FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'engineering task not found' USING ERRCODE = 'P0002';
  END IF;

  v_owner := v_task.requested_by;
  v_revision := (p_snapshot->>'revision')::integer;
  v_event := p_snapshot->'events'->(jsonb_array_length(p_snapshot->'events') - 1);
  v_expiry := (p_grant->>'expiresAt')::bigint;

  IF v_task.state <> 'awaiting_approval'
     OR v_task.revision <> p_expected_revision
     OR p_snapshot->>'taskId' <> p_task_id
     OR (p_snapshot->>'requestedBy')::uuid <> v_owner
     OR p_snapshot->>'state' <> 'executing'
     OR v_revision <> p_expected_revision + 1
     OR (v_event->>'revision')::integer <> v_revision
     OR v_event->>'to' <> 'executing'
     OR p_snapshot->>'proposalHash' IS DISTINCT FROM v_task.snapshot->>'proposalHash'
     OR p_snapshot->'proposal' IS DISTINCT FROM v_task.snapshot->'proposal'
     OR p_snapshot->>'executionBaseSha' IS DISTINCT FROM v_task.snapshot->>'executionBaseSha'
     OR p_snapshot->>'executionBranch' IS DISTINCT FROM v_task.snapshot->>'executionBranch'
     OR p_grant->>'taskId' <> p_task_id
     OR p_grant->>'taskHash' IS DISTINCT FROM p_snapshot->>'proposalHash'
     OR p_grant->>'approvedBy' IS DISTINCT FROM v_owner::text
     OR p_grant->>'baseSha' IS DISTINCT FROM p_snapshot->>'executionBaseSha'
     OR p_grant->>'branch' IS DISTINCT FROM p_snapshot->>'executionBranch'
     OR p_grant->>'branch' IS DISTINCT FROM ('evo/task-' || p_task_id)
     OR coalesce(p_grant->>'baseSha', '') !~ '^[a-f0-9]{40} (extract(epoch FROM clock_timestamp()) * 1000)::bigint
     OR v_expiry > (extract(epoch FROM clock_timestamp()) * 1000)::bigint + 900000
     OR NOT EXISTS (
       SELECT 1
       FROM jsonb_array_elements(p_snapshot->'approvals') a
       WHERE a->>'scope' = 'exact-code-task'
         AND a->>'approvedBy' = v_owner::text
         AND a->>'taskHash' = p_snapshot->>'proposalHash'
         AND a->>'consumed' = 'true'
         AND (a->>'expiresAt')::bigint = v_expiry
     ) THEN
    RAISE EXCEPTION 'owner approval, task revision, proposal or execution grant mismatch' USING ERRCODE = '42501';
  END IF;

  INSERT INTO private.evo_control_commands(command, payload, requested_by)
  VALUES (
    'workspace_apply',
    jsonb_build_object(
      'taskId', p_task_id,
      'task', p_snapshot->'proposal',
      'approval', p_grant
    ),
    v_owner
  )
  RETURNING id INTO v_command_id;

  UPDATE private.evo_engineering_tasks
     SET state = 'executing',
         revision = v_revision,
         snapshot = p_snapshot,
         updated_at = now(),
         last_error = NULL
   WHERE task_id = p_task_id AND revision = p_expected_revision;

  INSERT INTO private.evo_engineering_task_events(task_id, revision, event)
  VALUES (p_task_id, v_revision, v_event);

  RETURN jsonb_build_object(
    'taskId', p_task_id,
    'requested_by', v_owner,
    'state', 'executing',
    'revision', v_revision,
    'snapshot', p_snapshot,
    'command_id', v_command_id
  );
END;
$function$;

REVOKE ALL ON FUNCTION public.evo_enqueue_approved_engineering_apply(text, integer, jsonb, jsonb) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.evo_enqueue_approved_engineering_apply(text, integer, jsonb, jsonb) TO service_role;

-- Block caller-manufactured workspace_apply envelopes. The bridge above is the
-- only supported way to enqueue that non-idempotent filesystem write command.
CREATE OR REPLACE FUNCTION public.evo_enqueue_workspace_command(p_command text, p_payload jsonb DEFAULT '{}'::jsonb)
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
    'engineering_task_transition','engineering_task_attach','engineering_task_approve'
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
    'engineering_task_create','engineering_task_get','engineering_task_transition',
    'engineering_task_attach','engineering_task_approve'
  ]::text[]) THEN
    RAISE EXCEPTION 'Unsupported workspace command.' USING ERRCODE = '22023';
  END IF;
  IF p_command = 'workspace_apply' THEN
    RAISE EXCEPTION 'workspace_apply can only be enqueued by the approved engineering-task bridge.' USING ERRCODE = '42501';
  END IF;
  IF p_payload IS NULL OR jsonb_typeof(p_payload) <> 'object' OR octet_length(p_payload::text) > 2000000 THEN
    RAISE EXCEPTION 'Workspace command payload is invalid or too large.' USING ERRCODE = '22023';
  END IF;
  IF p_command IN ('codespaces_status','codespaces_start','codespaces_stop','codespaces_restart')
     AND p_payload <> '{}'::jsonb THEN
    RAISE EXCEPTION 'Codespaces lifecycle commands accept no caller-supplied payload.' USING ERRCODE = '22023';
  END IF;
  IF p_command NOT IN ('codespaces_status','codespaces_start','codespaces_stop','codespaces_restart')
     AND p_command <> ALL(hosted_commands)
     AND NOT EXISTS (
       SELECT 1 FROM private.evo_control_commands
       WHERE requested_by = caller AND command = 'codespaces_start' AND status IN ('queued','running')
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

REVOKE ALL ON FUNCTION public.evo_enqueue_workspace_command(text, jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.evo_enqueue_workspace_command(text, jsonb) TO authenticated;

-- Workspace apply may include worktree creation and test execution. Give this
-- single command a longer bounded lease; other commands keep the two-minute lease.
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
    'engineering_task_attach','engineering_task_approve'
  ]::text[];
  retryable_reads text[] := ARRAY['inspect']::text[];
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
      lease_expires_at = now() + CASE WHEN c.command = 'workspace_apply' THEN interval '10 minutes' ELSE interval '2 minutes' END,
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

REVOKE ALL ON FUNCTION public.evo_claim_command() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.evo_claim_command() TO service_role;

     OR coalesce(p_grant->>'nonce', '') !~ '^[a-f0-9]{32} (extract(epoch FROM clock_timestamp()) * 1000)::bigint
     OR v_expiry > (extract(epoch FROM clock_timestamp()) * 1000)::bigint + 900000
     OR NOT EXISTS (
       SELECT 1
       FROM jsonb_array_elements(p_snapshot->'approvals') a
       WHERE a->>'scope' = 'exact-code-task'
         AND a->>'approvedBy' = v_owner::text
         AND a->>'taskHash' = p_snapshot->>'proposalHash'
         AND a->>'consumed' = 'true'
         AND (a->>'expiresAt')::bigint = v_expiry
     ) THEN
    RAISE EXCEPTION 'owner approval, task revision, proposal or execution grant mismatch' USING ERRCODE = '42501';
  END IF;

  INSERT INTO private.evo_control_commands(command, payload, requested_by)
  VALUES (
    'workspace_apply',
    jsonb_build_object(
      'taskId', p_task_id,
      'task', p_snapshot->'proposal',
      'approval', p_grant
    ),
    v_owner
  )
  RETURNING id INTO v_command_id;

  UPDATE private.evo_engineering_tasks
     SET state = 'executing',
         revision = v_revision,
         snapshot = p_snapshot,
         updated_at = now(),
         last_error = NULL
   WHERE task_id = p_task_id AND revision = p_expected_revision;

  INSERT INTO private.evo_engineering_task_events(task_id, revision, event)
  VALUES (p_task_id, v_revision, v_event);

  RETURN jsonb_build_object(
    'taskId', p_task_id,
    'requested_by', v_owner,
    'state', 'executing',
    'revision', v_revision,
    'snapshot', p_snapshot,
    'command_id', v_command_id
  );
END;
$function$;

REVOKE ALL ON FUNCTION public.evo_enqueue_approved_engineering_apply(text, integer, jsonb, jsonb) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.evo_enqueue_approved_engineering_apply(text, integer, jsonb, jsonb) TO service_role;

-- Block caller-manufactured workspace_apply envelopes. The bridge above is the
-- only supported way to enqueue that non-idempotent filesystem write command.
CREATE OR REPLACE FUNCTION public.evo_enqueue_workspace_command(p_command text, p_payload jsonb DEFAULT '{}'::jsonb)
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
    'engineering_task_transition','engineering_task_attach','engineering_task_approve'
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
    'engineering_task_create','engineering_task_get','engineering_task_transition',
    'engineering_task_attach','engineering_task_approve'
  ]::text[]) THEN
    RAISE EXCEPTION 'Unsupported workspace command.' USING ERRCODE = '22023';
  END IF;
  IF p_command = 'workspace_apply' THEN
    RAISE EXCEPTION 'workspace_apply can only be enqueued by the approved engineering-task bridge.' USING ERRCODE = '42501';
  END IF;
  IF p_payload IS NULL OR jsonb_typeof(p_payload) <> 'object' OR octet_length(p_payload::text) > 2000000 THEN
    RAISE EXCEPTION 'Workspace command payload is invalid or too large.' USING ERRCODE = '22023';
  END IF;
  IF p_command IN ('codespaces_status','codespaces_start','codespaces_stop','codespaces_restart')
     AND p_payload <> '{}'::jsonb THEN
    RAISE EXCEPTION 'Codespaces lifecycle commands accept no caller-supplied payload.' USING ERRCODE = '22023';
  END IF;
  IF p_command NOT IN ('codespaces_status','codespaces_start','codespaces_stop','codespaces_restart')
     AND p_command <> ALL(hosted_commands)
     AND NOT EXISTS (
       SELECT 1 FROM private.evo_control_commands
       WHERE requested_by = caller AND command = 'codespaces_start' AND status IN ('queued','running')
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

REVOKE ALL ON FUNCTION public.evo_enqueue_workspace_command(text, jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.evo_enqueue_workspace_command(text, jsonb) TO authenticated;

-- Workspace apply may include worktree creation and test execution. Give this
-- single command a longer bounded lease; other commands keep the two-minute lease.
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
    'engineering_task_attach','engineering_task_approve'
  ]::text[];
  retryable_reads text[] := ARRAY['inspect']::text[];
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
      lease_expires_at = now() + CASE WHEN c.command = 'workspace_apply' THEN interval '10 minutes' ELSE interval '2 minutes' END,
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

REVOKE ALL ON FUNCTION public.evo_claim_command() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.evo_claim_command() TO service_role;

     OR v_expiry IS NULL
     OR v_expiry <= (extract(epoch FROM clock_timestamp()) * 1000)::bigint
     OR v_expiry > (extract(epoch FROM clock_timestamp()) * 1000)::bigint + 900000
     OR NOT EXISTS (
       SELECT 1
       FROM jsonb_array_elements(p_snapshot->'approvals') a
       WHERE a->>'scope' = 'exact-code-task'
         AND a->>'approvedBy' = v_owner::text
         AND a->>'taskHash' = p_snapshot->>'proposalHash'
         AND a->>'consumed' = 'true'
         AND (a->>'expiresAt')::bigint = v_expiry
     ) THEN
    RAISE EXCEPTION 'owner approval, task revision, proposal or execution grant mismatch' USING ERRCODE = '42501';
  END IF;

  INSERT INTO private.evo_control_commands(command, payload, requested_by)
  VALUES (
    'workspace_apply',
    jsonb_build_object(
      'taskId', p_task_id,
      'task', p_snapshot->'proposal',
      'approval', p_grant
    ),
    v_owner
  )
  RETURNING id INTO v_command_id;

  UPDATE private.evo_engineering_tasks
     SET state = 'executing',
         revision = v_revision,
         snapshot = p_snapshot,
         updated_at = now(),
         last_error = NULL
   WHERE task_id = p_task_id AND revision = p_expected_revision;

  INSERT INTO private.evo_engineering_task_events(task_id, revision, event)
  VALUES (p_task_id, v_revision, v_event);

  RETURN jsonb_build_object(
    'taskId', p_task_id,
    'requested_by', v_owner,
    'state', 'executing',
    'revision', v_revision,
    'snapshot', p_snapshot,
    'command_id', v_command_id
  );
END;
$function$;

REVOKE ALL ON FUNCTION public.evo_enqueue_approved_engineering_apply(text, integer, jsonb, jsonb) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.evo_enqueue_approved_engineering_apply(text, integer, jsonb, jsonb) TO service_role;

-- Block caller-manufactured workspace_apply envelopes. The bridge above is the
-- only supported way to enqueue that non-idempotent filesystem write command.
CREATE OR REPLACE FUNCTION public.evo_enqueue_workspace_command(p_command text, p_payload jsonb DEFAULT '{}'::jsonb)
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
    'engineering_task_transition','engineering_task_attach','engineering_task_approve'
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
    'engineering_task_create','engineering_task_get','engineering_task_transition',
    'engineering_task_attach','engineering_task_approve'
  ]::text[]) THEN
    RAISE EXCEPTION 'Unsupported workspace command.' USING ERRCODE = '22023';
  END IF;
  IF p_command = 'workspace_apply' THEN
    RAISE EXCEPTION 'workspace_apply can only be enqueued by the approved engineering-task bridge.' USING ERRCODE = '42501';
  END IF;
  IF p_payload IS NULL OR jsonb_typeof(p_payload) <> 'object' OR octet_length(p_payload::text) > 2000000 THEN
    RAISE EXCEPTION 'Workspace command payload is invalid or too large.' USING ERRCODE = '22023';
  END IF;
  IF p_command IN ('codespaces_status','codespaces_start','codespaces_stop','codespaces_restart')
     AND p_payload <> '{}'::jsonb THEN
    RAISE EXCEPTION 'Codespaces lifecycle commands accept no caller-supplied payload.' USING ERRCODE = '22023';
  END IF;
  IF p_command NOT IN ('codespaces_status','codespaces_start','codespaces_stop','codespaces_restart')
     AND p_command <> ALL(hosted_commands)
     AND NOT EXISTS (
       SELECT 1 FROM private.evo_control_commands
       WHERE requested_by = caller AND command = 'codespaces_start' AND status IN ('queued','running')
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

REVOKE ALL ON FUNCTION public.evo_enqueue_workspace_command(text, jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.evo_enqueue_workspace_command(text, jsonb) TO authenticated;

-- Workspace apply may include worktree creation and test execution. Give this
-- single command a longer bounded lease; other commands keep the two-minute lease.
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
    'engineering_task_attach','engineering_task_approve'
  ]::text[];
  retryable_reads text[] := ARRAY['inspect']::text[];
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
      lease_expires_at = now() + CASE WHEN c.command = 'workspace_apply' THEN interval '10 minutes' ELSE interval '2 minutes' END,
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

REVOKE ALL ON FUNCTION public.evo_claim_command() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.evo_claim_command() TO service_role;
