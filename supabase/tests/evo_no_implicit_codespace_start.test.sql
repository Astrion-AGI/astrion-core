BEGIN;

DO $$
DECLARE
  definition text := lower(pg_get_functiondef('public.evo_enqueue_workspace_command(text,jsonb)'::regprocedure));
BEGIN
  IF position('values (''codespaces_start''' IN definition) > 0 THEN
    RAISE EXCEPTION 'Workspace reads can still enqueue an implicit Codespace start.';
  END IF;
  IF position('workspace_status' IN definition) = 0 OR position('workspace_read' IN definition) = 0 THEN
    RAISE EXCEPTION 'Read-only Codespace commands were unexpectedly removed.';
  END IF;
  IF position('codespaces_start' IN definition) = 0 THEN
    RAISE EXCEPTION 'Explicit owner-requested Codespace start command is unavailable.';
  END IF;
END;
$$;

ROLLBACK;
