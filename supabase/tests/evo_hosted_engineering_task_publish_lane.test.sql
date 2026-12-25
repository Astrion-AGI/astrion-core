-- Owner-approved pull-request publication is a hosted-controller command only.
BEGIN;

DO $$
DECLARE
  v_id uuid;
  v_codespace jsonb;
  v_hosted jsonb;
BEGIN
  PERFORM set_config('request.jwt.claim.role', 'service_role', true);
  PERFORM set_config('request.jwt.claims', '{"role":"service_role"}', true);

  INSERT INTO private.evo_control_commands(command, payload)
  VALUES (
    'engineering_task_publish_pr',
    jsonb_build_object('taskId', 'task-publish-lane-001', 'taskHash', repeat('a', 64))
  )
  RETURNING id INTO v_id;

  v_codespace := public.evo_claim_command();
  IF v_codespace IS NOT NULL THEN
    RAISE EXCEPTION 'Codespace worker claimed an owner-approved PR publication command.';
  END IF;

  v_hosted := public.evo_claim_controller_command();
  IF v_hosted IS NULL OR (v_hosted->>'id')::uuid <> v_id THEN
    RAISE EXCEPTION 'Hosted controller did not claim the PR publication command.';
  END IF;

  UPDATE private.evo_control_commands
  SET status = 'completed', completed_at = now(), lease_expires_at = null
  WHERE id = v_id;
END;
$$;

ROLLBACK;
