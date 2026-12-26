-- Durable, owner-isolated SENTRY snapshots for the ephemeral hosted browser lane.
-- The browser runtime itself never receives the Supabase service credential.
CREATE TABLE IF NOT EXISTS private.evo_browser_sentry_state (
  requested_by uuid PRIMARY KEY,
  revision bigint NOT NULL DEFAULT 0 CHECK (revision >= 0),
  snapshot jsonb NOT NULL CHECK (
    jsonb_typeof(snapshot) = 'object'
    AND snapshot->>'schemaVersion' IS NOT DISTINCT FROM '2'
    AND jsonb_typeof(snapshot->'evidence') IS NOT DISTINCT FROM 'array'
    AND jsonb_typeof(snapshot->'failures') IS NOT DISTINCT FROM 'array'
    AND jsonb_typeof(snapshot->'calibration') IS NOT DISTINCT FROM 'array'
    AND octet_length(snapshot::text) <= 2000000
  ),
  updated_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE private.evo_browser_sentry_state ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON private.evo_browser_sentry_state FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE ON private.evo_browser_sentry_state TO service_role;

CREATE OR REPLACE FUNCTION public.evo_get_browser_sentry_state(p_requested_by uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, private, auth
AS $$
DECLARE
  v_row private.evo_browser_sentry_state;
BEGIN
  IF coalesce(auth.role(), '') <> 'service_role' THEN
    RAISE EXCEPTION 'service role required' USING ERRCODE = '42501';
  END IF;
  SELECT * INTO v_row
  FROM private.evo_browser_sentry_state
  WHERE requested_by = p_requested_by;
  IF NOT FOUND THEN RETURN NULL; END IF;
  RETURN jsonb_build_object('revision', v_row.revision, 'snapshot', v_row.snapshot);
END;
$$;

CREATE OR REPLACE FUNCTION public.evo_save_browser_sentry_state(
  p_requested_by uuid,
  p_expected_revision bigint,
  p_snapshot jsonb
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, private, auth
AS $$
DECLARE
  v_row private.evo_browser_sentry_state;
  v_saved boolean := false;
BEGIN
  IF coalesce(auth.role(), '') <> 'service_role' THEN
    RAISE EXCEPTION 'service role required' USING ERRCODE = '42501';
  END IF;
  IF p_requested_by IS NULL OR p_expected_revision IS NULL OR p_expected_revision < 0
     OR jsonb_typeof(p_snapshot) IS DISTINCT FROM 'object'
     OR p_snapshot->>'schemaVersion' IS DISTINCT FROM '2'
     OR jsonb_typeof(p_snapshot->'evidence') IS DISTINCT FROM 'array'
     OR jsonb_typeof(p_snapshot->'failures') IS DISTINCT FROM 'array'
     OR jsonb_typeof(p_snapshot->'calibration') IS DISTINCT FROM 'array'
     OR octet_length(p_snapshot::text) > 2000000 THEN
    RAISE EXCEPTION 'invalid SENTRY snapshot or revision' USING ERRCODE = '22023';
  END IF;

  IF p_expected_revision = 0 THEN
    INSERT INTO private.evo_browser_sentry_state(requested_by, revision, snapshot)
    VALUES (p_requested_by, 1, p_snapshot)
    ON CONFLICT (requested_by) DO NOTHING
    RETURNING * INTO v_row;
    v_saved := FOUND;
  END IF;

  IF NOT v_saved THEN
    UPDATE private.evo_browser_sentry_state
       SET revision = revision + 1,
           snapshot = p_snapshot,
           updated_at = now()
     WHERE requested_by = p_requested_by
       AND revision = p_expected_revision
     RETURNING * INTO v_row;
    v_saved := FOUND;
  END IF;

  IF NOT v_saved THEN
    RAISE EXCEPTION 'SENTRY snapshot revision conflict' USING ERRCODE = '40001';
  END IF;
  RETURN jsonb_build_object('revision', v_row.revision, 'snapshot', v_row.snapshot);
END;
$$;

REVOKE ALL ON FUNCTION public.evo_get_browser_sentry_state(uuid) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.evo_save_browser_sentry_state(uuid, bigint, jsonb) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.evo_get_browser_sentry_state(uuid) TO service_role;
GRANT EXECUTE ON FUNCTION public.evo_save_browser_sentry_state(uuid, bigint, jsonb) TO service_role;
