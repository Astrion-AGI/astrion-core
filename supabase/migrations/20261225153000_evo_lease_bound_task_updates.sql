-- Require a current durable lease owner for every hosted engineering task update.
-- A worker whose lease expired or was claimed by another worker cannot overwrite
-- the newer owner's snapshot, even if its optimistic revision is still current.

CREATE OR REPLACE FUNCTION public.evo_update_leased_engineering_task(
  p_task_id text,
  p_worker text,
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
  IF p_worker IS NULL OR p_worker !~ '^[a-z0-9][a-z0-9._-]{2,63}$' THEN
    RAISE EXCEPTION 'invalid engineering worker identity' USING ERRCODE = '22023';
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
     OR v_revision IS NULL
     OR v_state IS NULL
     OR v_revision <> p_expected_revision + 1
     OR (v_event->>'revision')::integer IS DISTINCT FROM v_revision
     OR v_event->>'to' IS DISTINCT FROM v_state THEN
    RAISE EXCEPTION 'task revision or latest event is inconsistent' USING ERRCODE = '22023';
  END IF;

  UPDATE private.evo_engineering_tasks
     SET state = v_state,
         revision = v_revision,
         snapshot = p_snapshot,
         last_error = CASE WHEN v_state IN ('blocked','failed') THEN p_snapshot->>'error' ELSE NULL END,
         updated_at = now()
   WHERE task_id = p_task_id
     AND revision = p_expected_revision
     AND lease_owner = p_worker
     AND lease_expires_at > now()
   RETURNING * INTO v_row;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'task revision conflict or active worker lease not owned' USING ERRCODE = '40001';
  END IF;

  INSERT INTO private.evo_engineering_task_events(task_id, revision, event)
  VALUES (p_task_id, v_revision, v_event);

  RETURN to_jsonb(v_row);
END;
$$;

REVOKE ALL ON FUNCTION public.evo_update_leased_engineering_task(text, text, integer, jsonb) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.evo_update_leased_engineering_task(text, text, integer, jsonb) TO service_role;

-- Retire the lease-unaware update path. Hosted task writes must use the
-- lease-bound RPC above; create/read operations remain separately available.
REVOKE ALL ON FUNCTION public.evo_update_engineering_task(text, integer, jsonb) FROM PUBLIC, anon, authenticated, service_role;

COMMENT ON FUNCTION public.evo_update_leased_engineering_task(text, text, integer, jsonb) IS
  'Atomically updates an E.V.O. engineering task only while the supplied service worker owns its unexpired durable lease.';
