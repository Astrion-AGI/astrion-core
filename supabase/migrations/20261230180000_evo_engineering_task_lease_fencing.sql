-- Per-claim fencing for hosted engineering tasks. Recovered into the current mainline.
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

  RETURN to_jsonb(v_row);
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

REVOKE ALL ON FUNCTION public.evo_heartbeat_engineering_task(text,text,uuid) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.evo_release_engineering_task(text,text,uuid) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.evo_update_fenced_engineering_task(text,text,uuid,integer,jsonb) FROM PUBLIC, anon, authenticated;

GRANT EXECUTE ON FUNCTION public.evo_heartbeat_engineering_task(text,text,uuid) TO service_role;
GRANT EXECUTE ON FUNCTION public.evo_release_engineering_task(text,text,uuid) TO service_role;
GRANT EXECUTE ON FUNCTION public.evo_update_fenced_engineering_task(text,text,uuid,integer,jsonb) TO service_role;

COMMENT ON COLUMN private.evo_engineering_tasks.lease_token IS
  'Fresh opaque token for each claim; fences stale workers even when worker IDs are reused.';


-- Read-only schema preflight. The hosted executor remains disabled unless the
-- complete fenced RPC contract and lease-token column are present.
CREATE OR REPLACE FUNCTION public.evo_engineering_runtime_ready()
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, private, auth
AS $$
BEGIN
  IF coalesce(auth.role(), '') <> 'service_role' THEN
    RAISE EXCEPTION 'service role required' USING ERRCODE = '42501';
  END IF;
  RETURN EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'private' AND table_name = 'evo_engineering_tasks'
      AND column_name = 'lease_token' AND data_type = 'uuid'
  )
  AND to_regprocedure('public.evo_claim_engineering_task(text)') IS NOT NULL
  AND to_regprocedure('public.evo_heartbeat_engineering_task(text,text,uuid)') IS NOT NULL
  AND to_regprocedure('public.evo_release_engineering_task(text,text,uuid)') IS NOT NULL
  AND to_regprocedure('public.evo_update_fenced_engineering_task(text,text,uuid,integer,jsonb)') IS NOT NULL
  AND to_regprocedure('public.evo_get_engineering_task_lease_history(text)') IS NOT NULL
  AND to_regprocedure('public.evo_record_continuum_event(text,text,text,jsonb)') IS NOT NULL
  AND to_regprocedure('public.evo_list_open_continuum_sessions(timestamptz,integer)') IS NOT NULL
  AND to_regclass('private.evo_continuum_session_events') IS NOT NULL;
END;
$$;
REVOKE ALL ON FUNCTION public.evo_engineering_runtime_ready() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.evo_engineering_runtime_ready() TO service_role;


CREATE OR REPLACE FUNCTION public.evo_get_engineering_task_lease_history(p_task_id text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, private, auth
AS $$
DECLARE v_events jsonb;
BEGIN
  IF coalesce(auth.role(), '') <> 'service_role' THEN
    RAISE EXCEPTION 'service role required' USING ERRCODE = '42501';
  END IF;
  IF p_task_id IS NULL OR p_task_id !~ '^[a-z0-9][a-z0-9-]{7,63}$' THEN
    RAISE EXCEPTION 'invalid engineering task ID' USING ERRCODE = '22023';
  END IF;
  SELECT coalesce(jsonb_agg(jsonb_build_object(
    'event_type', event_type, 'worker', worker,
    'lease_expires_at', lease_expires_at, 'created_at', created_at
  ) ORDER BY id), '[]'::jsonb)
  INTO v_events
  FROM private.evo_engineering_task_lease_events
  WHERE task_id = p_task_id;
  RETURN jsonb_build_object('complete', true, 'events', v_events);
END;
$$;
REVOKE ALL ON FUNCTION public.evo_get_engineering_task_lease_history(text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.evo_get_engineering_task_lease_history(text) TO service_role;


-- ASTRION CONTINUUM: append-only session events distinguish continuous work
-- from separate invocations and expose interrupted sessions without guessing
-- their exact stop time.
CREATE TABLE IF NOT EXISTS private.evo_continuum_session_events (
  id bigint GENERATED BY DEFAULT AS IDENTITY PRIMARY KEY,
  run_id text NOT NULL CHECK (run_id ~ '^[A-Za-z0-9._:-]{1,100}$'),
  worker_kind text NOT NULL CHECK (worker_kind IN ('codespace','hosted_controller')),
  event_type text NOT NULL CHECK (event_type IN ('started','completed','interrupted')),
  occurred_at timestamptz NOT NULL DEFAULT now(),
  details jsonb NOT NULL DEFAULT '{}'::jsonb
    CHECK (jsonb_typeof(details)='object' AND octet_length(details::text)<=4000),
  UNIQUE (run_id, event_type)
);
CREATE INDEX IF NOT EXISTS evo_continuum_session_events_open_idx
  ON private.evo_continuum_session_events (occurred_at, run_id)
  WHERE event_type='started';
ALTER TABLE private.evo_continuum_session_events ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON private.evo_continuum_session_events FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT ON private.evo_continuum_session_events TO service_role;

CREATE OR REPLACE FUNCTION public.evo_record_continuum_event(
  p_run_id text, p_worker_kind text, p_event_type text, p_details jsonb DEFAULT '{}'::jsonb
) RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER
SET search_path=pg_catalog, private, auth
AS $$
DECLARE v_existing text;
BEGIN
  IF coalesce(auth.role(),'') <> 'service_role' THEN
    RAISE EXCEPTION 'service role required' USING ERRCODE='42501';
  END IF;
  IF p_run_id IS NULL OR p_run_id !~ '^[A-Za-z0-9._:-]{1,100}$'
     OR p_worker_kind IS NULL OR p_worker_kind NOT IN ('codespace','hosted_controller')
     OR p_event_type IS NULL OR p_event_type NOT IN ('started','completed','interrupted')
     OR p_details IS NULL OR jsonb_typeof(p_details) <> 'object'
     OR octet_length(p_details::text)>4000 THEN
    RAISE EXCEPTION 'invalid ASTRION CONTINUUM event' USING ERRCODE='22023';
  END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended(p_run_id, 0));
  IF EXISTS (SELECT 1 FROM private.evo_continuum_session_events
    WHERE run_id=p_run_id AND event_type='started' AND worker_kind<>p_worker_kind) THEN
    RAISE EXCEPTION 'CONTINUUM run identity cannot change worker kind' USING ERRCODE='23514';
  END IF;
  IF p_event_type='started' THEN
    IF EXISTS (SELECT 1 FROM private.evo_continuum_session_events
      WHERE run_id=p_run_id AND event_type IN ('completed','interrupted')) THEN
      RAISE EXCEPTION 'terminal CONTINUUM session cannot be restarted' USING ERRCODE='23514';
    END IF;
    INSERT INTO private.evo_continuum_session_events(run_id,worker_kind,event_type,details)
    VALUES(p_run_id,p_worker_kind,'started',p_details)
    ON CONFLICT(run_id,event_type) DO NOTHING;
    RETURN true;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM private.evo_continuum_session_events
    WHERE run_id=p_run_id AND worker_kind=p_worker_kind AND event_type='started') THEN
    RAISE EXCEPTION 'CONTINUUM terminal event requires a matching start record' USING ERRCODE='23514';
  END IF;
  SELECT event_type INTO v_existing FROM private.evo_continuum_session_events
    WHERE run_id=p_run_id AND event_type IN ('completed','interrupted') LIMIT 1;
  IF v_existing IS NOT NULL THEN
    IF v_existing=p_event_type THEN RETURN true; END IF;
    RAISE EXCEPTION 'CONTINUUM session already has a different terminal event' USING ERRCODE='23514';
  END IF;
  INSERT INTO private.evo_continuum_session_events(run_id,worker_kind,event_type,details)
  VALUES(p_run_id,p_worker_kind,p_event_type,p_details);
  RETURN true;
END;
$$;

CREATE OR REPLACE FUNCTION public.evo_list_open_continuum_sessions(
  p_before timestamptz DEFAULT now()-interval '15 minutes',
  p_limit integer DEFAULT 20
) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER
SET search_path=pg_catalog,private,auth
AS $$
DECLARE v_result jsonb;
BEGIN
  IF coalesce(auth.role(),'') <> 'service_role' THEN
    RAISE EXCEPTION 'service role required' USING ERRCODE='42501';
  END IF;
  IF p_before IS NULL OR p_limit IS NULL OR p_limit<1 OR p_limit>100 THEN
    RAISE EXCEPTION 'invalid CONTINUUM stale-session query' USING ERRCODE='22023';
  END IF;
  SELECT coalesce(jsonb_agg(to_jsonb(s) ORDER BY s.occurred_at),'[]'::jsonb)
  INTO v_result
  FROM (
    SELECT started.run_id AS "runId", started.worker_kind AS "workerKind",
           started.occurred_at AS "startedAt", started.details
    FROM private.evo_continuum_session_events started
    WHERE started.event_type='started' AND started.occurred_at<=p_before
      AND NOT EXISTS (
        SELECT 1 FROM private.evo_continuum_session_events terminal
        WHERE terminal.run_id=started.run_id
          AND terminal.event_type IN ('completed','interrupted')
      )
    ORDER BY started.occurred_at ASC
    LIMIT p_limit
  ) s;
  RETURN v_result;
END;
$$;

REVOKE ALL ON FUNCTION public.evo_record_continuum_event(text,text,text,jsonb) FROM PUBLIC,anon,authenticated;
REVOKE ALL ON FUNCTION public.evo_list_open_continuum_sessions(timestamptz,integer) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.evo_record_continuum_event(text,text,text,jsonb) TO service_role;
GRANT EXECUTE ON FUNCTION public.evo_list_open_continuum_sessions(timestamptz,integer) TO service_role;
COMMENT ON TABLE private.evo_continuum_session_events IS
  'Append-only ASTRION CONTINUUM session ledger. A start without a terminal event is a detectable interruption, not a completed continuous session.';
