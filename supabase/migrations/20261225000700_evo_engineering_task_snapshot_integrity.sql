-- Keep immutable engineering-task identity fields aligned with the durable row.
CREATE OR REPLACE FUNCTION public.evo_update_engineering_task(
  p_task_id text,
  p_expected_revision integer,
  p_snapshot jsonb
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, private, auth
AS $$
DECLARE
  v_event jsonb;
  v_row private.evo_engineering_tasks;
  v_revision integer;
  v_state text;
  v_expected_events jsonb;
BEGIN
  IF coalesce(auth.role(), '') <> 'service_role' THEN
    RAISE EXCEPTION 'service role required' USING ERRCODE = '42501';
  END IF;
  IF jsonb_typeof(p_snapshot) <> 'object'
     OR jsonb_typeof(p_snapshot->'events') <> 'array'
     OR jsonb_array_length(p_snapshot->'events') < 1 THEN
    RAISE EXCEPTION 'valid task snapshot and event history required' USING ERRCODE = '22023';
  END IF;

  -- Lock and load the authoritative identity before validating the new snapshot.
  SELECT * INTO v_row
    FROM private.evo_engineering_tasks
   WHERE task_id = p_task_id
     AND revision = p_expected_revision
   FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'task revision conflict or task not found' USING ERRCODE = '40001';
  END IF;

  v_revision := (p_snapshot->>'revision')::integer;
  v_state := p_snapshot->>'state';
  v_event := p_snapshot->'events'->(jsonb_array_length(p_snapshot->'events') - 1);

  IF p_snapshot->>'taskId' IS DISTINCT FROM p_task_id
     OR v_revision <> p_expected_revision + 1
     OR (v_event->>'revision')::integer <> v_revision
     OR v_event->>'to' IS DISTINCT FROM v_state THEN
    RAISE EXCEPTION 'task revision or latest event is inconsistent' USING ERRCODE = '22023';
  END IF;

  IF (p_snapshot->>'requestedBy')::uuid IS DISTINCT FROM v_row.requested_by
     OR p_snapshot->>'repository' IS DISTINCT FROM v_row.repository
     OR p_snapshot->>'baseRef' IS DISTINCT FROM v_row.base_ref
     OR (p_snapshot->>'objective') IS DISTINCT FROM (v_row.snapshot->>'objective') THEN
    RAISE EXCEPTION 'task owner, repository, base ref, and objective are immutable' USING ERRCODE = '22023';
  END IF;

  -- Preserve the complete append-only event sequence, including the 200-event rolling window.
  IF jsonb_array_length(v_row.snapshot->'events') >= 200 THEN
    v_expected_events := (v_row.snapshot->'events' - 0) || jsonb_build_array(v_event);
  ELSE
    v_expected_events := v_row.snapshot->'events' || jsonb_build_array(v_event);
  END IF;
  IF p_snapshot->'events' IS DISTINCT FROM v_expected_events THEN
    RAISE EXCEPTION 'task event history must be append-only' USING ERRCODE = '22023';
  END IF;

  UPDATE private.evo_engineering_tasks
     SET state = v_state,
         revision = v_revision,
         snapshot = p_snapshot,
         last_error = CASE WHEN v_state IN ('blocked','failed') THEN p_snapshot->>'error' ELSE NULL END,
         updated_at = now()
   WHERE task_id = p_task_id
     AND revision = p_expected_revision
   RETURNING * INTO v_row;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'task revision conflict or task not found' USING ERRCODE = '40001';
  END IF;

  INSERT INTO private.evo_engineering_task_events(task_id, revision, event)
  VALUES (p_task_id, v_revision, v_event);
  RETURN to_jsonb(v_row);
END;
$$;

REVOKE ALL ON FUNCTION public.evo_update_engineering_task(text, integer, jsonb)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.evo_update_engineering_task(text, integer, jsonb)
  TO service_role;
