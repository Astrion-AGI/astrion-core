-- ASTRION CONTINUUM: one append-only, vehicle-wide VILFORGE mission ledger.
-- This migration is intentionally not applied automatically. Hosted VILFORGE
-- work remains fail-closed until the schema is reviewed, backed up and enabled.

CREATE TABLE IF NOT EXISTS private.evo_vilforge_missions (
  mission_id text PRIMARY KEY CHECK (mission_id = 'astrion-inferno-r'),
  vehicle_id text NOT NULL CHECK (vehicle_id = 'ASTRION-INFERNO-R'),
  baseline_commit text NOT NULL CHECK (baseline_commit ~ '^[a-f0-9]{40}$'),
  revision integer NOT NULL CHECK (revision >= 0),
  head_hash text NOT NULL CHECK (head_hash ~ '^[a-f0-9]{64}$'),
  stages jsonb NOT NULL CHECK (jsonb_typeof(stages) = 'object'),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS private.evo_vilforge_mission_events (
  mission_id text NOT NULL REFERENCES private.evo_vilforge_missions(mission_id),
  revision integer NOT NULL CHECK (revision >= 0),
  task_id text NOT NULL CHECK (task_id ~ '^[a-z0-9][a-z0-9-]{7,63}$'),
  event jsonb NOT NULL CHECK (jsonb_typeof(event) = 'object' AND octet_length(event::text) <= 12000),
  event_hash text NOT NULL CHECK (event_hash ~ '^[a-f0-9]{64}$'),
  previous_hash text CHECK (previous_hash IS NULL OR previous_hash ~ '^[a-f0-9]{64}$'),
  occurred_at timestamptz NOT NULL,
  PRIMARY KEY (mission_id, revision),
  UNIQUE (mission_id, event_hash)
);

CREATE INDEX IF NOT EXISTS evo_vilforge_mission_events_task_idx
  ON private.evo_vilforge_mission_events (task_id, occurred_at DESC);

ALTER TABLE private.evo_vilforge_missions ENABLE ROW LEVEL SECURITY;
ALTER TABLE private.evo_vilforge_mission_events ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON private.evo_vilforge_missions FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON private.evo_vilforge_mission_events FROM PUBLIC, anon, authenticated, service_role;

CREATE OR REPLACE FUNCTION private.evo_reject_vilforge_event_mutation()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = ''
AS $$
BEGIN
  RAISE EXCEPTION 'VILFORGE CONTINUUM mission events are append-only'
    USING ERRCODE = '42501';
END;
$$;

DROP TRIGGER IF EXISTS evo_vilforge_events_immutable ON private.evo_vilforge_mission_events;
CREATE TRIGGER evo_vilforge_events_immutable
  BEFORE UPDATE OR DELETE ON private.evo_vilforge_mission_events
  FOR EACH ROW EXECUTE FUNCTION private.evo_reject_vilforge_event_mutation();
REVOKE ALL ON FUNCTION private.evo_reject_vilforge_event_mutation() FROM PUBLIC, anon, authenticated, service_role;

CREATE OR REPLACE FUNCTION public.evo_append_vilforge_mission_event(
  p_mission_id text,
  p_vehicle_id text,
  p_task_id text,
  p_expected_revision integer,
  p_expected_head_hash text,
  p_baseline_commit text,
  p_event jsonb,
  p_stages jsonb
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_mission private.evo_vilforge_missions;
  v_revision integer;
  v_event_hash text;
  v_previous_hash text;
  v_stage text;
  v_status text;
BEGIN
  IF coalesce(auth.jwt()->>'role', '') <> 'service_role' THEN
    RAISE EXCEPTION 'service role required' USING ERRCODE = '42501';
  END IF;
  IF p_mission_id IS DISTINCT FROM 'astrion-inferno-r'
     OR p_vehicle_id IS DISTINCT FROM 'ASTRION-INFERNO-R'
     OR p_task_id IS NULL OR p_task_id !~ '^[a-z0-9][a-z0-9-]{7,63}$'
     OR p_expected_revision IS NULL OR p_expected_revision < -1
     OR p_baseline_commit IS NULL OR p_baseline_commit !~ '^[a-f0-9]{40}$'
     OR jsonb_typeof(p_event) IS DISTINCT FROM 'object'
     OR jsonb_typeof(p_event->'details') IS DISTINCT FROM 'object'
     OR jsonb_typeof(p_stages) IS DISTINCT FROM 'object'
     OR octet_length(p_event::text) > 12000 THEN
    RAISE EXCEPTION 'invalid VILFORGE mission event request' USING ERRCODE = '22023';
  END IF;

  v_revision := (p_event->>'revision')::integer;
  v_event_hash := p_event->>'hash';
  v_previous_hash := p_event->>'previousHash';
  IF v_event_hash IS NULL OR v_event_hash !~ '^[a-f0-9]{64}$'
     OR p_event->>'taskId' IS DISTINCT FROM p_task_id
     OR v_revision IS DISTINCT FROM p_expected_revision + 1
     OR (p_expected_head_hash IS NULL AND v_previous_hash IS NOT NULL)
     OR (p_expected_head_hash IS NOT NULL AND v_previous_hash IS DISTINCT FROM p_expected_head_hash) THEN
    RAISE EXCEPTION 'VILFORGE event does not extend the exact expected hash-chain head' USING ERRCODE = '22023';
  END IF;

  FOREACH v_stage IN ARRAY ARRAY['VIE','LBD','FORGE','VALIDATION','RENDERED_INSPECTION','INDEPENDENT_REVIEW'] LOOP
    v_status := p_stages->v_stage->>'status';
    IF v_status IS NULL OR v_status NOT IN ('pending','awaiting_evidence','in_progress','completed','blocked') THEN
      RAISE EXCEPTION 'invalid VILFORGE stage state: %', v_stage USING ERRCODE = '22023';
    END IF;
    IF p_stages->v_stage->'artifactHash' IS NOT NULL
       AND p_stages->v_stage->'artifactHash' <> 'null'::jsonb
       AND (p_stages->v_stage->>'artifactHash') !~ '^[a-f0-9]{64}$' THEN
      RAISE EXCEPTION 'invalid VILFORGE stage artifact hash: %', v_stage USING ERRCODE = '22023';
    END IF;
  END LOOP;

  IF p_expected_revision = -1 THEN
    IF p_expected_head_hash IS NOT NULL OR v_revision <> 0 OR v_previous_hash IS NOT NULL
       OR p_event->>'type' IS DISTINCT FROM 'mission_initialized'
       OR p_event->>'sourceCommit' IS DISTINCT FROM p_baseline_commit THEN
      RAISE EXCEPTION 'first VILFORGE event must initialize the mission at revision zero' USING ERRCODE = '22023';
    END IF;
    INSERT INTO private.evo_vilforge_missions (
      mission_id, vehicle_id, baseline_commit, revision, head_hash, stages
    ) VALUES (
      p_mission_id, p_vehicle_id, p_baseline_commit, v_revision, v_event_hash, p_stages
    );
  ELSE
    SELECT * INTO v_mission
    FROM private.evo_vilforge_missions
    WHERE mission_id = p_mission_id
    FOR UPDATE;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'VILFORGE mission has not been initialized' USING ERRCODE = 'P0002';
    END IF;
    IF v_mission.revision <> p_expected_revision
       OR v_mission.head_hash IS DISTINCT FROM p_expected_head_hash
       OR v_mission.baseline_commit IS DISTINCT FROM p_baseline_commit THEN
      RAISE EXCEPTION 'VILFORGE mission revision or baseline conflict' USING ERRCODE = '40001';
    END IF;
    UPDATE private.evo_vilforge_missions
    SET revision = v_revision, head_hash = v_event_hash, stages = p_stages, updated_at = now()
    WHERE mission_id = p_mission_id;
  END IF;

  INSERT INTO private.evo_vilforge_mission_events (
    mission_id, revision, task_id, event, event_hash, previous_hash, occurred_at
  ) VALUES (
    p_mission_id, v_revision, p_task_id, p_event, v_event_hash, v_previous_hash,
    (p_event->>'at')::timestamptz
  );

  RETURN jsonb_build_object(
    'accepted', true, 'revision', v_revision, 'head_hash', v_event_hash
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.evo_get_vilforge_mission(p_mission_id text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_mission private.evo_vilforge_missions;
  v_events jsonb;
BEGIN
  IF coalesce(auth.jwt()->>'role', '') <> 'service_role' THEN
    RAISE EXCEPTION 'service role required' USING ERRCODE = '42501';
  END IF;
  IF p_mission_id IS DISTINCT FROM 'astrion-inferno-r' THEN
    RAISE EXCEPTION 'unknown VILFORGE mission' USING ERRCODE = '22023';
  END IF;
  SELECT * INTO v_mission
  FROM private.evo_vilforge_missions
  WHERE mission_id = p_mission_id;
  IF NOT FOUND THEN RETURN NULL; END IF;

  SELECT coalesce(jsonb_agg(event ORDER BY revision), '[]'::jsonb)
  INTO v_events
  FROM private.evo_vilforge_mission_events
  WHERE mission_id = p_mission_id;

  RETURN jsonb_build_object(
    'mission_id', v_mission.mission_id,
    'vehicle_id', v_mission.vehicle_id,
    'baseline_commit', v_mission.baseline_commit,
    'revision', v_mission.revision,
    'head_hash', v_mission.head_hash,
    'stages', v_mission.stages,
    'events', v_events
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.evo_vilforge_runtime_ready()
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  IF coalesce(auth.jwt()->>'role', '') <> 'service_role' THEN
    RAISE EXCEPTION 'service role required' USING ERRCODE = '42501';
  END IF;
  RETURN to_regclass('private.evo_vilforge_missions') IS NOT NULL
    AND to_regclass('private.evo_vilforge_mission_events') IS NOT NULL
    AND EXISTS (
      SELECT 1 FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
      WHERE n.nspname = 'private' AND c.relname IN ('evo_vilforge_missions','evo_vilforge_mission_events')
      GROUP BY n.nspname HAVING bool_and(c.relrowsecurity)
    )
    AND EXISTS (
      SELECT 1 FROM pg_trigger t
      WHERE t.tgrelid = to_regclass('private.evo_vilforge_mission_events')
        AND t.tgname = 'evo_vilforge_events_immutable' AND NOT t.tgisinternal
    )
    AND to_regprocedure('public.evo_append_vilforge_mission_event(text,text,text,integer,text,text,jsonb,jsonb)') IS NOT NULL
    AND to_regprocedure('public.evo_get_vilforge_mission(text)') IS NOT NULL;
END;
$$;

REVOKE ALL ON FUNCTION public.evo_append_vilforge_mission_event(text,text,text,integer,text,text,jsonb,jsonb) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.evo_get_vilforge_mission(text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.evo_vilforge_runtime_ready() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.evo_append_vilforge_mission_event(text,text,text,integer,text,text,jsonb,jsonb) TO service_role;
GRANT EXECUTE ON FUNCTION public.evo_get_vilforge_mission(text) TO service_role;
GRANT EXECUTE ON FUNCTION public.evo_vilforge_runtime_ready() TO service_role;

COMMENT ON TABLE private.evo_vilforge_missions IS
  'Canonical vehicle-wide ASTRION INFERNO R VILFORGE CONTINUUM mission state. Baseline changes require a separate owner-approved process.';
COMMENT ON TABLE private.evo_vilforge_mission_events IS
  'Append-only VILFORGE stage receipts, chained by canonical SHA-256 hashes and scoped to exact engineering task IDs.';
