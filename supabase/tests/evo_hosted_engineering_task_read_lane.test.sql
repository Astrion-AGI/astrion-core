-- The pinned engineering source-read command must run on the hosted controller,
-- never on the Codespace worker or by waking a Codespace.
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
    'engineering_task_read',
    jsonb_build_object('taskId', 'task-read-lane-001', 'paths', jsonb_build_array('evo/index.html'))
  )
  RETURNING id INTO v_id;

  v_codespace := public.evo_claim_command();
  IF v_codespace IS NOT NULL THEN
    RAISE EXCEPTION 'Codespace worker claimed a hosted engineering source-read command.';
  END IF;

  v_hosted := public.evo_claim_controller_command();
  IF v_hosted IS NULL OR (v_hosted->>'id')::uuid <> v_id THEN
    RAISE EXCEPTION 'Hosted controller did not claim the engineering source-read command.';
  END IF;

  UPDATE private.evo_control_commands
  SET status = 'completed', completed_at = now(), lease_expires_at = null
  WHERE id = v_id;
END;
$$;

ROLLBACK;
