-- Keep CI finalization as an internal controller operation. The public
-- authenticated enqueue RPC may request owner approval, but cannot synthesize
-- the internal phase=finalize payload (which is created only by the service-role
-- enqueue RPC after the durable task reaches testing).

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
    RAISE EXCEPTION 'Authentication required.' USING ERRCODE = '42501';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM public.memberships WHERE user_id = caller AND role = 'owner'
  ) THEN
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
  IF p_payload IS NULL OR jsonb_typeof(p_payload) <> 'object'
     OR octet_length(p_payload::text) > 2000000 THEN
    RAISE EXCEPTION 'Workspace command payload is invalid or too large.' USING ERRCODE = '22023';
  END IF;
  IF p_command IN ('codespaces_status','codespaces_start','codespaces_stop','codespaces_restart')
     AND p_payload <> '{}'::jsonb THEN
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
  IF p_command = 'engineering_task_approve'
     AND p_payload->>'phase' = 'finalize' THEN
    RAISE EXCEPTION 'CI finalization is an internal controller operation.' USING ERRCODE = '42501';
  END IF;

  INSERT INTO private.evo_control_commands(command, payload, requested_by)
  VALUES (p_command, p_payload, caller)
  RETURNING id INTO new_id;
  RETURN new_id;
END;
$function$;

REVOKE ALL ON FUNCTION public.evo_enqueue_workspace_command(text, jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.evo_enqueue_workspace_command(text, jsonb) TO authenticated;

COMMENT ON FUNCTION public.evo_enqueue_workspace_command(text, jsonb) IS
  'Authenticated owner enqueue; internal engineering_task_approve phase=finalize is reserved for the service-role controller RPC.';
