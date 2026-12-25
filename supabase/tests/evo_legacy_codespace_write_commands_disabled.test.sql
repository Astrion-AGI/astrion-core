BEGIN;

DO $$
DECLARE
  v_command text;
BEGIN
  PERFORM set_config('request.jwt.claim.role', 'service_role', true);
  PERFORM set_config('request.jwt.claims', '{"role":"service_role"}', true);

  IF EXISTS (
    SELECT 1 FROM private.evo_control_commands
    WHERE command IN ('workspace_apply','workspace_test')
      AND status IN ('queued','running')
  ) THEN
    RAISE EXCEPTION 'A retired Codespace write/test command remains claimable.';
  END IF;

  FOREACH v_command IN ARRAY ARRAY['workspace_apply','workspace_test'] LOOP
    BEGIN
      INSERT INTO private.evo_control_commands(command, payload)
      VALUES (v_command, '{}'::jsonb);
      RAISE EXCEPTION 'Retired command % was accepted by the database allowlist.', v_command;
    EXCEPTION WHEN check_violation THEN
      NULL;
    END;
  END LOOP;
END;
$$;

ROLLBACK;
