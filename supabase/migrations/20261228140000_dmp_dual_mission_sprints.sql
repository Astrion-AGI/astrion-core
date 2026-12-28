-- Persistent, owner-bound DMP sprint snapshots with compare-and-swap revisions.
-- This migration is intentionally staged only; do not apply to production until
-- the independent backup and migration-history reconciliation gates are verified.

CREATE TABLE IF NOT EXISTS private.evo_dmp_sprints (
  sprint_id text PRIMARY KEY CHECK (sprint_id ~ '^[a-z0-9][a-z0-9-]{7,63}$'),
  requested_by uuid NOT NULL,
  revision integer NOT NULL DEFAULT 0 CHECK (revision >= 0),
  snapshot jsonb NOT NULL CHECK (jsonb_typeof(snapshot) = 'object'),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CHECK (snapshot->>'sprintId' = sprint_id),
  CHECK (snapshot->>'ownerId' = requested_by::text),
  CHECK ((snapshot->>'revision')::integer = revision),
  CHECK (jsonb_typeof(snapshot->'tasks') = 'array'),
  CHECK (jsonb_typeof(snapshot->'events') = 'array')
);

CREATE INDEX IF NOT EXISTS evo_dmp_sprints_owner_updated_idx
  ON private.evo_dmp_sprints (requested_by, updated_at DESC);

CREATE TABLE IF NOT EXISTS private.evo_dmp_sprint_events (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  sprint_id text NOT NULL REFERENCES private.evo_dmp_sprints(sprint_id) ON DELETE RESTRICT,
  event_index integer NOT NULL CHECK (event_index >= 0),
  event jsonb NOT NULL CHECK (jsonb_typeof(event) = 'object'),
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (sprint_id, event_index)
);

CREATE INDEX IF NOT EXISTS evo_dmp_sprint_events_sprint_idx
  ON private.evo_dmp_sprint_events (sprint_id, event_index);

ALTER TABLE private.evo_dmp_sprints ENABLE ROW LEVEL SECURITY;
ALTER TABLE private.evo_dmp_sprint_events ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON private.evo_dmp_sprints FROM PUBLIC, anon, authenticated;
REVOKE ALL ON private.evo_dmp_sprint_events FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE ON private.evo_dmp_sprints TO service_role;
GRANT SELECT, INSERT ON private.evo_dmp_sprint_events TO service_role;
GRANT USAGE, SELECT ON SEQUENCE private.evo_dmp_sprint_events_id_seq TO service_role;

CREATE OR REPLACE FUNCTION public.evo_create_dmp_sprint(p_snapshot jsonb)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, private, auth
AS $$
DECLARE
  v_id text;
  v_owner uuid;
  v_revision integer;
  v_events jsonb;
  v_row private.evo_dmp_sprints;
BEGIN
  IF coalesce(auth.role(), '') <> 'service_role' THEN
    RAISE EXCEPTION 'service role required' USING ERRCODE = '42501';
  END IF;
  IF jsonb_typeof(p_snapshot) <> 'object'
     OR jsonb_typeof(p_snapshot->'tasks') <> 'array'
     OR jsonb_array_length(p_snapshot->'tasks') < 1
     OR jsonb_typeof(p_snapshot->'events') <> 'array'
     OR jsonb_array_length(p_snapshot->'events') < 1
     OR jsonb_typeof(p_snapshot->'missionIds') <> 'object' THEN
    RAISE EXCEPTION 'valid dual-mission sprint snapshot required' USING ERRCODE = '22023';
  END IF;
  v_id := p_snapshot->>'sprintId';
  v_owner := (p_snapshot->>'ownerId')::uuid;
  v_revision := (p_snapshot->>'revision')::integer;
  v_events := p_snapshot->'events';
  IF v_revision <> 0
     OR coalesce(p_snapshot->'missionIds'->>'founder', '') = ''
     OR coalesce(p_snapshot->'missionIds'->>'agentImprovement', '') = '' THEN
    RAISE EXCEPTION 'new DMP sprint must start at revision zero with both missions' USING ERRCODE = '22023';
  END IF;
  INSERT INTO private.evo_dmp_sprints(sprint_id, requested_by, revision, snapshot)
  VALUES (v_id, v_owner, v_revision, p_snapshot)
  RETURNING * INTO v_row;
  INSERT INTO private.evo_dmp_sprint_events(sprint_id, event_index, event)
  SELECT v_id, (entry.ordinality - 1)::integer, entry.value
    FROM jsonb_array_elements(v_events) WITH ORDINALITY AS entry(value, ordinality);
  RETURN to_jsonb(v_row);
END;
$$;

CREATE OR REPLACE FUNCTION public.evo_get_dmp_sprint(p_sprint_id text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, private, auth
AS $$
DECLARE
  v_row private.evo_dmp_sprints;
BEGIN
  IF coalesce(auth.role(), '') <> 'service_role' THEN
    RAISE EXCEPTION 'service role required' USING ERRCODE = '42501';
  END IF;
  SELECT * INTO v_row
    FROM private.evo_dmp_sprints
   WHERE sprint_id = p_sprint_id;
  IF NOT FOUND THEN RETURN NULL; END IF;
  RETURN to_jsonb(v_row);
END;
$$;

CREATE OR REPLACE FUNCTION public.evo_update_dmp_sprint(
  p_sprint_id text,
  p_expected_revision integer,
  p_snapshot jsonb
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, private, auth
AS $$
DECLARE
  v_row private.evo_dmp_sprints;
  v_old_event_count integer;
  v_new_revision integer;
BEGIN
  IF coalesce(auth.role(), '') <> 'service_role' THEN
    RAISE EXCEPTION 'service role required' USING ERRCODE = '42501';
  END IF;
  IF jsonb_typeof(p_snapshot) <> 'object'
     OR jsonb_typeof(p_snapshot->'events') <> 'array'
     OR p_snapshot->>'sprintId' <> p_sprint_id THEN
    RAISE EXCEPTION 'valid DMP sprint update required' USING ERRCODE = '22023';
  END IF;
  SELECT * INTO v_row
    FROM private.evo_dmp_sprints
   WHERE sprint_id = p_sprint_id
   FOR UPDATE;
  IF NOT FOUND OR v_row.revision <> p_expected_revision THEN
    RAISE EXCEPTION 'DMP sprint revision conflict or sprint not found' USING ERRCODE = '40001';
  END IF;
  v_new_revision := (p_snapshot->>'revision')::integer;
  IF v_new_revision <> p_expected_revision + 1
     OR p_snapshot->>'ownerId' <> v_row.requested_by::text
     OR jsonb_array_length(p_snapshot->'events') < jsonb_array_length(v_row.snapshot->'events') THEN
    RAISE EXCEPTION 'DMP sprint revision, owner or event history is inconsistent' USING ERRCODE = '22023';
  END IF;
  v_old_event_count := jsonb_array_length(v_row.snapshot->'events');
  IF p_snapshot->'missionIds' IS DISTINCT FROM v_row.snapshot->'missionIds'
     OR EXISTS (
       SELECT 1
         FROM jsonb_array_elements(v_row.snapshot->'events') WITH ORDINALITY AS old_event(value, ordinality)
        WHERE p_snapshot->'events'->((old_event.ordinality - 1)::integer) IS DISTINCT FROM old_event.value
     ) THEN
    RAISE EXCEPTION 'DMP mission identity and existing event history are immutable' USING ERRCODE = '22023';
  END IF;
  UPDATE private.evo_dmp_sprints
     SET revision = v_new_revision,
         snapshot = p_snapshot,
         updated_at = now()
   WHERE sprint_id = p_sprint_id
   RETURNING * INTO v_row;
  INSERT INTO private.evo_dmp_sprint_events(sprint_id, event_index, event)
  SELECT p_sprint_id, (entry.ordinality - 1)::integer, entry.value
    FROM jsonb_array_elements(p_snapshot->'events') WITH ORDINALITY AS entry(value, ordinality)
   WHERE entry.ordinality > v_old_event_count;
  RETURN to_jsonb(v_row);
END;
$$;

REVOKE ALL ON FUNCTION public.evo_create_dmp_sprint(jsonb) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.evo_get_dmp_sprint(text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.evo_update_dmp_sprint(text, integer, jsonb) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.evo_create_dmp_sprint(jsonb) TO service_role;
GRANT EXECUTE ON FUNCTION public.evo_get_dmp_sprint(text) TO service_role;
GRANT EXECUTE ON FUNCTION public.evo_update_dmp_sprint(text, integer, jsonb) TO service_role;


CREATE OR REPLACE FUNCTION public.evo_list_active_dmp_sprints(p_limit integer DEFAULT 10)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, private, auth
AS $$
DECLARE
  v_rows jsonb;
BEGIN
  IF coalesce(auth.role(), '') <> 'service_role' THEN
    RAISE EXCEPTION 'service role required' USING ERRCODE = '42501';
  END IF;
  IF p_limit IS NULL OR p_limit < 1 OR p_limit > 50 THEN
    RAISE EXCEPTION 'DMP sprint limit must be between 1 and 50' USING ERRCODE = '22023';
  END IF;
  SELECT coalesce(jsonb_agg(to_jsonb(active_rows) ORDER BY active_rows.updated_at ASC), '[]'::jsonb)
    INTO v_rows
    FROM (
      SELECT sprint_id, requested_by, revision, snapshot, created_at, updated_at
        FROM private.evo_dmp_sprints
       WHERE EXISTS (
         SELECT 1
           FROM jsonb_array_elements(snapshot->'tasks') AS task(value)
          WHERE task.value->>'status' IN ('queued', 'leased', 'running', 'checkpointed')
       )
       ORDER BY updated_at ASC
       LIMIT p_limit
    ) AS active_rows;
  RETURN v_rows;
END;
$$;

REVOKE ALL ON FUNCTION public.evo_list_active_dmp_sprints(integer) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.evo_list_active_dmp_sprints(integer) TO service_role;
