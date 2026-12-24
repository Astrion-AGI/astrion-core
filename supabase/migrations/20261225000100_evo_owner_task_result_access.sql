-- Restore owner visibility for the engineering commands accepted by the queue.
-- This is a forward-only repair: do not edit or replay earlier migration files.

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
    'id', id,
    'command', command,
    'status', status,
    'result', result,
    'error', error,
    'created_at', created_at,
    'completed_at', completed_at
  )
  INTO command_row
  FROM private.evo_control_commands
  WHERE id = p_id
    AND requested_by = caller
    AND command = ANY(ARRAY[
      'workspace_status','workspace_read','workspace_apply','workspace_test',
      'code_generate','code_repair',
      'codespaces_status','codespaces_start','codespaces_stop','codespaces_restart',
      'engineering_task_create','engineering_task_get','engineering_task_transition',
      'engineering_task_attach','engineering_task_approve'
    ]::text[]);

  RETURN command_row;
END;
$function$;

REVOKE ALL ON FUNCTION public.evo_get_workspace_command(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.evo_get_workspace_command(uuid) TO authenticated;

-- Task snapshots remain private/service-role-only. Owners can read only their
-- own task through this narrow RPC, using auth.uid() rather than caller input.
CREATE OR REPLACE FUNCTION public.evo_get_owner_engineering_task(p_task_id text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, private, public, auth
AS $function$
DECLARE
  caller uuid := auth.uid();
  task_row jsonb;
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
    'taskId', task_id,
    'requestedBy', requested_by,
    'repository', repository,
    'baseRef', base_ref,
    'state', state,
    'revision', revision,
    'snapshot', snapshot,
    'createdAt', created_at,
    'updatedAt', updated_at
  )
  INTO task_row
  FROM private.evo_engineering_tasks
  WHERE task_id = p_task_id
    AND requested_by = caller;

  RETURN task_row;
END;
$function$;

REVOKE ALL ON FUNCTION public.evo_get_owner_engineering_task(text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.evo_get_owner_engineering_task(text) TO authenticated;
