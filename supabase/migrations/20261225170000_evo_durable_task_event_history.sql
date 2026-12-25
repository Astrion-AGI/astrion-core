-- Expose the append-only task event ledger for deterministic recovery.
-- Snapshots retain a compact 200-event window; this read path supplies the
-- complete ledger (up to 1,000 revisions) without inflating every snapshot.
CREATE OR REPLACE FUNCTION public.evo_get_engineering_task(p_task_id text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, private, auth
AS $$
DECLARE
  v_row private.evo_engineering_tasks;
  v_event_count integer;
  v_events jsonb;
BEGIN
  IF coalesce(auth.role(), '') <> 'service_role' THEN
    RAISE EXCEPTION 'service role required' USING ERRCODE = '42501';
  END IF;
  IF p_task_id IS NULL OR p_task_id !~ '^[a-z0-9][a-z0-9-]{7,63}$' THEN
    RAISE EXCEPTION 'valid engineering task ID required' USING ERRCODE = '22023';
  END IF;

  SELECT * INTO v_row
  FROM private.evo_engineering_tasks
  WHERE task_id = p_task_id;
  IF NOT FOUND THEN RETURN NULL; END IF;

  SELECT count(*)::integer INTO v_event_count
  FROM private.evo_engineering_task_events
  WHERE task_id = p_task_id;

  SELECT coalesce(jsonb_agg(ledger.event ORDER BY ledger.revision), '[]'::jsonb)
  INTO v_events
  FROM (
    SELECT revision, event
    FROM private.evo_engineering_task_events
    WHERE task_id = p_task_id
    ORDER BY revision
    LIMIT 1000
  ) AS ledger;

  RETURN to_jsonb(v_row) || jsonb_build_object(
    'task_event_history', v_events,
    'task_event_history_complete', v_event_count = v_row.revision + 1 AND v_event_count <= 1000,
    'task_event_history_count', v_event_count
  );
END;
$$;

REVOKE ALL ON FUNCTION public.evo_get_engineering_task(text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.evo_get_engineering_task(text) TO service_role;

COMMENT ON FUNCTION public.evo_get_engineering_task(text) IS
  'Returns the task snapshot plus its complete append-only event ledger when the ledger contains at most 1,000 contiguous revisions; incomplete histories are explicitly marked.';
