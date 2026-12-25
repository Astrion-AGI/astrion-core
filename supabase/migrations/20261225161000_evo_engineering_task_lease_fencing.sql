-- Per-claim fencing for hosted engineering tasks.
-- A worker identity is not a lease identity: the same runner ID may be reused
-- after a timeout/retry. Every claim therefore receives a fresh opaque token.

ALTER TABLE private.evo_engineering_tasks
  ADD COLUMN IF NOT EXISTS lease_token uuid;

CREATE OR REPLACE FUNCTION public.evo_claim_engineering_task(p_worker text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, private, auth
AS $$
DECLARE
  v_row private.evo_engineering_tasks;
  v_lease_history jsonb;
  v_lease_history_count integer;
BEGIN
  IF coalesce(auth.role(), '') <> 'service_role' THEN
    RAISE EXCEPTION 'service role required' USING ERRCODE = '42501';
  END IF;
  IF p_worker IS NULL OR p_worker !~ '^[a-z0-9][a-z0-9._-]{2,63}$' THEN
    RAISE EXCEPTION 'invalid engineering worker identity' USING ERRCODE = '22023';
  END IF;

  WITH candidate AS (
    SELECT task_id
    FROM private.evo_engineering_tasks
    WHERE state IN ('executing','testing')
      AND (lease_owner IS NULL OR lease_expires_at <= now())
    ORDER BY updated_at ASC, created_at ASC
    FOR UPDATE SKIP LOCKED
    LIMIT 1
  )
  UPDATE private.evo_engineering_tasks t
  SET lease_owner = p_worker,
      lease_token = gen_random_uuid(),
      lease_expires_at = now() + interval '3 minutes'
  FROM candidate c
  WHERE t.task_id = c.task_id
  RETURNING t.* INTO v_row;

  IF NOT FOUND THEN RETURN NULL; END IF;

  INSERT INTO private.evo_engineering_task_lease_events(task_id, worker, event_type, lease_expires_at)
  VALUES (v_row.task_id, p_worker, 'claimed', v_row.lease_expires_at);

  SELECT count(*)::integer
  INTO v_lease_history_count
  FROM private.evo_engineering_task_lease_events
  WHERE task_id = v_row.task_id;

  SELECT coalesce(
    jsonb_agg(
      jsonb_build_object(
        'event_type', recent.event_type,
        'created_at', recent.created_at
      )
      ORDER BY recent.created_at, recent.id
    ),
    '[]'::jsonb
  )
  INTO v_lease_history
  FROM (
    SELECT id, event_type, created_at
    FROM private.evo_engineering_task_lease_events
    WHERE task_id = v_row.task_id
    ORDER BY created_at DESC, id DESC
    LIMIT 100
  ) AS recent;

  -- Keep the task row's existing fields intact and append a bounded, auditable
  -- lease history. The completeness flag prevents a truncated log from being
  -- mistaken for the full retry history by the recovery supervisor.
  RETURN to_jsonb(v_row) || jsonb_build_object(
    'lease_history', v_lease_history,
    'lease_history_complete', v_lease_history_count <= 100,
    'lease_history_count', v_lease_history_count
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.evo_heartbeat_engineering_task(
  p_task_id text, p_worker text, p_lease_token uuid
)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, private, auth
AS $$
DECLARE
  v_expiry timestamptz;
BEGIN
  IF coalesce(auth.role(), '') <> 'service_role' THEN
    RAISE EXCEPTION 'service role required' USING ERRCODE = '42501';
  END IF;
  IF p_worker IS NULL OR p_worker !~ '^[a-z0-9][a-z0-9._-]{2,63}$' OR p_lease_token IS NULL THEN
    RAISE EXCEPTION 'valid engineering worker and lease token required' USING ERRCODE = '22023';
  END IF;

  UPDATE private.evo_engineering_tasks
  SET lease_expires_at = now() + interval '3 minutes'
  WHERE task_id = p_task_id
    AND lease_owner = p_worker
    AND lease_token = p_lease_token
    AND lease_expires_at > now()
  RETURNING lease_expires_at INTO v_expiry;

  IF NOT FOUND THEN RETURN false; END IF;

  INSERT INTO private.evo_engineering_task_lease_events(task_id, worker, event_type, lease_expires_at)
  VALUES (p_task_id, p_worker, 'heartbeat', v_expiry);
  RETURN true;
END;
$$;

CREATE OR REPLACE FUNCTION public.evo_release_engineering_task(
  p_task_id text, p_worker text, p_lease_token uuid
)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, private, auth
AS $$
BEGIN
  IF coalesce(auth.role(), '') <> 'service_role' THEN
    RAISE EXCEPTION 'service role required' USING ERRCODE = '42501';
  END IF;
  IF p_worker IS NULL OR p_worker !~ '^[a-z0-9][a-z0-9._-]{2,63}$' OR p_lease_token IS NULL THEN
    RAISE EXCEPTION 'valid engineering worker and lease token required' USING ERRCODE = '22023';
  END IF;

  UPDATE private.evo_engineering_tasks
  SET lease_owner = NULL, lease_token = NULL, lease_expires_at = NULL
  WHERE task_id = p_task_id
    AND lease_owner = p_worker
    AND lease_token = p_lease_token
    AND lease_expires_at > now();

  IF NOT FOUND THEN RETURN false; END IF;

  INSERT INTO private.evo_engineering_task_lease_events(task_id, worker, event_type)
  VALUES (p_task_id, p_worker, 'released');
  RETURN true;
END;
$$;

CREATE OR REPLACE FUNCTION public.evo_update_fenced_engineering_task(
  p_task_id text,
  p_worker text,
  p_lease_token uuid,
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
  IF p_worker IS NULL OR p_worker !~ '^[a-z0-9][a-z0-9._-]{2,63}$' OR p_lease_token IS NULL THEN
    RAISE EXCEPTION 'valid engineering worker and lease token required' USING ERRCODE = '22023';
  END IF;
  IF jsonb_typeof(p_snapshot) IS DISTINCT FROM 'object'
     OR jsonb_typeof(p_snapshot->'events') IS DISTINCT FROM 'array'
     OR jsonb_array_length(p_snapshot->'events') < 1 THEN
    RAISE EXCEPTION 'valid task snapshot and event history required' USING ERRCODE = '22023';
  END IF;

  v_revision := (p_snapshot->>'revision')::integer;
  v_state := p_snapshot->>'state';
  v_event := p_snapshot->'events'->(jsonb_array_length(p_snapshot->'events') - 1);
  IF p_snapshot->>'taskId' IS DISTINCT FROM p_task_id
     OR v_revision IS NULL OR v_state IS NULL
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
    AND lease_token = p_lease_token
    AND lease_expires_at > now()
  RETURNING * INTO v_row;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'task revision conflict or fenced worker lease not owned' USING ERRCODE = '40001';
  END IF;

  INSERT INTO private.evo_engineering_task_events(task_id, revision, event)
  VALUES (p_task_id, v_revision, v_event);

  RETURN to_jsonb(v_row);
END;
$$;

-- Remove all old worker-ID-only mutation paths. They are unsafe when a worker
-- identity is reused by a later invocation after lease expiry.
REVOKE ALL ON FUNCTION public.evo_heartbeat_engineering_task(text,text) FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION public.evo_release_engineering_task(text,text) FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION public.evo_update_leased_engineering_task(text,text,integer,jsonb) FROM PUBLIC, anon, authenticated, service_role;

REVOKE ALL ON FUNCTION public.evo_heartbeat_engineering_task(text,text,uuid) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.evo_release_engineering_task(text,text,uuid) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.evo_update_fenced_engineering_task(text,text,uuid,integer,jsonb) FROM PUBLIC, anon, authenticated;

GRANT EXECUTE ON FUNCTION public.evo_heartbeat_engineering_task(text,text,uuid) TO service_role;
GRANT EXECUTE ON FUNCTION public.evo_release_engineering_task(text,text,uuid) TO service_role;
GRANT EXECUTE ON FUNCTION public.evo_update_fenced_engineering_task(text,text,uuid,integer,jsonb) TO service_role;

COMMENT ON COLUMN private.evo_engineering_tasks.lease_token IS
  'Fresh opaque token for each claim; fences stale workers even when worker IDs are reused.';
