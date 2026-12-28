-- Retire the legacy Codespace file-write and manual-test commands.
-- Hosted engineering uses pinned GitHub source, exact owner approval and
-- disposable hosted worktrees; Codespaces remain optional for read-only status.
BEGIN;

UPDATE private.evo_control_commands
SET status = 'failed',
    completed_at = now(),
    lease_expires_at = null,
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
      'engineering_task_create','engineering_task_get','engineering_task_read','engineering_task_transition',
      'engineering_task_attach','engineering_task_approve'
    ]::text[])
    OR (
      -- Preserve old terminal audit rows, but never allow new queued/running
      -- legacy write or manual-test commands to enter the worker queue.
      command = ANY (ARRAY['workspace_apply','workspace_test']::text[])
      AND status = ANY (ARRAY['completed','failed','dead_letter']::text[])
    )
  );

CREATE OR REPLACE FUNCTION public.evo_enqueue_workspace_command(
  p_command text,
  p_payload jsonb default '{}'::jsonb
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
    'code_generate','code_repair','engineering_task_create','engineering_task_get',
    'engineering_task_transition','engineering_task_attach','engineering_task_approve'
  ]::text[];
BEGIN
  IF caller IS NULL THEN
    RAISE EXCEPTION 'Authentication required.' USING errcode = '42501';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.memberships WHERE user_id = caller AND role = 'owner') THEN
    RAISE EXCEPTION 'An ASTRION workspace membership is required.' USING errcode = '42501';
  END IF;
  IF p_command <> ALL(ARRAY[
    'workspace_status','workspace_read',
    'code_generate','code_repair',
    'codespaces_status','codespaces_start','codespaces_stop','codespaces_restart',
    'engineering_task_create','engineering_task_get','engineering_task_transition',
    'engineering_task_attach','engineering_task_approve'
  ]::text[]) THEN
    RAISE EXCEPTION 'Unsupported workspace command.' USING errcode = '22023';
  END IF;
  IF p_payload IS NULL OR jsonb_typeof(p_payload) <> 'object' OR octet_length(p_payload::text) > 2000000 THEN
    RAISE EXCEPTION 'Workspace command payload is invalid or too large.' USING errcode = '22023';
  END IF;
  IF p_command IN ('codespaces_status','codespaces_start','codespaces_stop','codespaces_restart')
     AND p_payload <> '{}'::jsonb THEN
    RAISE EXCEPTION 'Codespaces lifecycle commands accept no caller-supplied payload.' USING errcode = '22023';
  END IF;

  IF p_command NOT IN ('codespaces_status','codespaces_start','codespaces_stop','codespaces_restart')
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

COMMENT ON FUNCTION public.evo_claim_command() IS
  'Service-role-only Codespace lane. Claims optional read-only workspace status/file reads and no engineering write or manual test commands.';

COMMENT ON FUNCTION public.evo_claim_controller_command() IS
  'Service-role-only hosted E.V.O. lane. Claims browser, planning, read-only GitHub, code proposal, engineering task and Codespaces lifecycle commands.';

COMMIT;
