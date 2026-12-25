-- Keep owner-initiated planning and approval updates separate from leased worker writes.
-- Owners may update only their own task while no worker holds an active lease.

CREATE OR REPLACE FUNCTION public.evo_update_owner_engineering_task(
  p_task_id text,
  p_owner uuid,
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
BEGIN
  IF coalesce(auth.role(), '') <> 'service_role' THEN
    RAISE EXCEPTION 'service role required' USING ERRCODE = '42501';
  END IF;
  IF p_owner IS NULL THEN
    RAISE EXCEPTION 'authenticated task owner required' USING ERRCODE = '22023';
  END IF;
  IF jsonb_typeof(p_snapshot) IS DISTINCT FROM 'object' THEN
    RAISE EXCEPTION 'valid task snapshot required' USING ERRCODE = '22023';
  END IF;
  IF jsonb_typeof(p_snapshot->'events') IS DISTINCT FROM 'array' THEN
    RAISE EXCEPTION 'task event history must be an array' USING ERRCODE = '22023';
  END IF;
  IF jsonb_array_length(p_snapshot->'events') < 1 THEN
    RAISE EXCEPTION 'task event history must not be empty' USING ERRCODE = '22023';
  END IF;

  v_revision := (p_snapshot->>'revision')::integer;
  v_state := p_snapshot->>'state';
  v_event := p_snapshot->'events'->(jsonb_array_length(p_snapshot->'events') - 1);
  IF p_snapshot->>'taskId' IS DISTINCT FROM p_task_id
     OR p_snapshot->>'requestedBy' IS DISTINCT FROM p_owner::text
     OR v_revision IS NULL
     OR v_state IS NULL
     OR v_revision <> p_expected_revision + 1
     OR (v_event->>'revision')::integer IS DISTINCT FROM v_revision
     OR v_event->>'to' IS DISTINCT FROM v_state THEN
    RAISE EXCEPTION 'task owner, revision or latest event is inconsistent' USING ERRCODE = '22023';
  END IF;

  UPDATE private.evo_engineering_tasks
     SET state = v_state,
         revision = v_revision,
         snapshot = p_snapshot,
         last_error = CASE WHEN v_state IN ('blocked','failed') THEN p_snapshot->>'error' ELSE NULL END,
         updated_at = now()
   WHERE task_id = p_task_id
     AND requested_by = p_owner
     AND revision = p_expected_revision
     AND (lease_owner IS NULL OR (lease_expires_at IS NOT NULL AND lease_expires_at <= now()))
   RETURNING * INTO v_row;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'task owner mismatch, revision conflict or active worker lease' USING ERRCODE = '40001';
  END IF;

  INSERT INTO private.evo_engineering_task_events(task_id, revision, event)
  VALUES (p_task_id, v_revision, v_event);

  RETURN to_jsonb(v_row);
END;
$$;

REVOKE ALL ON FUNCTION public.evo_update_owner_engineering_task(text, uuid, integer, jsonb) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.evo_update_owner_engineering_task(text, uuid, integer, jsonb) TO service_role;

COMMENT ON FUNCTION public.evo_update_owner_engineering_task(text, uuid, integer, jsonb) IS
  'Updates an E.V.O. task only for its authenticated owner and only while no unexpired worker lease is active.';
