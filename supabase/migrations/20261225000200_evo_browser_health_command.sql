-- Add a read-only browser health probe that runs only inside the persistent Codespace worker.
-- It must not wake a stopped Codespace or be consumed by the hosted lifecycle controller.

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
    'browser_health',
    'engineering_task_create','engineering_task_get','engineering_task_transition',
    'engineering_task_attach','engineering_task_approve'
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

  -- Browser health is passive: do not auto-start a Codespace just to run a probe.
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
      'engineering_task_attach','engineering_task_approve'
    ]::text[]);
  RETURN command_row;
END;
$function$;

REVOKE ALL ON FUNCTION public.evo_get_workspace_command(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.evo_get_workspace_command(uuid) TO authenticated;
