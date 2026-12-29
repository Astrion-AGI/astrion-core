-- Authorize a one-shot GitHub Actions wake only for an owner-owned,
-- queued command that belongs to the hosted controller lane.
BEGIN;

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
    'engineering_task_approve','browser_health'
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

REVOKE ALL ON FUNCTION public.evo_authorize_hosted_worker_wake(uuid) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.evo_authorize_hosted_worker_wake(uuid) TO authenticated;

COMMENT ON FUNCTION public.evo_authorize_hosted_worker_wake(uuid) IS
  'Owner-scoped authorization for a one-shot GitHub Actions wake of an already queued hosted-controller command. Does not read or expose command payloads.';

COMMIT;
