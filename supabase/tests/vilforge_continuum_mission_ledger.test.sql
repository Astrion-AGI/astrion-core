-- VILFORGE CONTINUUM shared vehicle mission ledger integration test.
-- Runs against the isolated PostgreSQL service created by quality.yml.

CREATE OR REPLACE FUNCTION auth.jwt()
RETURNS jsonb
LANGUAGE sql
STABLE
AS $$
  SELECT coalesce(nullif(current_setting('request.jwt.claims', true), ''), '{}')::jsonb
$$;
GRANT USAGE ON SCHEMA auth TO service_role;
GRANT EXECUTE ON FUNCTION auth.jwt() TO service_role;

SET request.jwt.claims = '{"role":"service_role"}';
SET ROLE service_role;

DO $$
DECLARE
  v_task text := 'inferno-ledger-test-0001';
  v_baseline text := repeat('a', 40);
  v_init_hash text := 'cffb6ca09b45071ed76cd692d8adf487e1d3e91e778706bb800566b49011f705';
  v_init_artifact_hash text := repeat('b', 64);
  v_lbd_hash text := 'c3404a90089fcf579f4e69c2102f87f6af1e2455fca3ff95f8e58231288e4a15';
  v_lbd_artifact_hash text := repeat('c', 64);
  v_stages jsonb := jsonb_build_object(
    'VIE', jsonb_build_object('status','awaiting_evidence','artifactHash',NULL),
    'LBD', jsonb_build_object('status','awaiting_evidence','artifactHash',NULL),
    'FORGE', jsonb_build_object('status','pending','artifactHash',NULL),
    'VALIDATION', jsonb_build_object('status','pending','artifactHash',NULL),
    'RENDERED_INSPECTION', jsonb_build_object('status','pending','artifactHash',NULL),
    'INDEPENDENT_REVIEW', jsonb_build_object('status','pending','artifactHash',NULL)
  );
  v_event jsonb;
  v_result jsonb;
  v_read jsonb;
BEGIN
  IF public.evo_vilforge_runtime_ready() IS DISTINCT FROM true THEN
    RAISE EXCEPTION 'VILFORGE runtime preflight did not verify the schema';
  END IF;

  v_event := jsonb_build_object(
    'revision', 0, 'type', 'mission_initialized', 'taskId', v_task,
    'stage', NULL, 'status', 'pending', 'artifactHash', v_init_artifact_hash,
    'sourceCommit', v_baseline, 'previousHash', NULL,
    'at', '2027-01-01T12:00:00Z', 'details', jsonb_build_object('test', true),
    'hash', v_init_hash
  );
  v_result := public.evo_append_vilforge_mission_event(
    'astrion-inferno-r', 'ASTRION-INFERNO-R', v_task,
    -1, NULL, v_baseline, v_event, v_stages
  );
  IF v_result->>'accepted' IS DISTINCT FROM 'true' OR (v_result->>'revision')::integer <> 0 THEN
    RAISE EXCEPTION 'VILFORGE mission initialization was not acknowledged';
  END IF;

  v_stages := jsonb_set(v_stages, '{LBD}',
    jsonb_build_object('status','completed','artifactHash',v_lbd_artifact_hash), true);
  v_event := jsonb_build_object(
    'revision', 1, 'type', 'lbd_design_bound', 'taskId', v_task,
    'stage', 'LBD', 'status', 'completed', 'artifactHash', v_lbd_artifact_hash,
    'sourceCommit', v_baseline, 'previousHash', v_init_hash,
    'at', '2027-01-01T12:01:00Z', 'details', jsonb_build_object('proposalBound', true),
    'hash', v_lbd_hash
  );
  v_result := public.evo_append_vilforge_mission_event(
    'astrion-inferno-r', 'ASTRION-INFERNO-R', v_task,
    0, v_init_hash, v_baseline, v_event, v_stages
  );
  IF v_result->>'accepted' IS DISTINCT FROM 'true' OR (v_result->>'revision')::integer <> 1 THEN
    RAISE EXCEPTION 'VILFORGE stage checkpoint was not acknowledged';
  END IF;

  v_read := public.evo_get_vilforge_mission('astrion-inferno-r');
  IF (v_read->>'revision')::integer <> 1
     OR v_read->>'head_hash' IS DISTINCT FROM v_lbd_hash
     OR v_read->'stages'->'LBD'->>'status' IS DISTINCT FROM 'completed'
     OR jsonb_array_length(v_read->'events') <> 2 THEN
    RAISE EXCEPTION 'VILFORGE mission readback does not match its append-only receipts';
  END IF;

  BEGIN
    v_event := jsonb_set(v_event, '{revision}', '2'::jsonb, true);
    v_event := jsonb_set(v_event, '{previousHash}', to_jsonb(repeat('d',64)), true);
    v_event := jsonb_set(v_event, '{hash}', to_jsonb(repeat('e',64)), true);
    PERFORM public.evo_append_vilforge_mission_event(
      'astrion-inferno-r', 'ASTRION-INFERNO-R', v_task,
      0, repeat('d',64), v_baseline, v_event, v_stages
    );
    RAISE EXCEPTION 'stale VILFORGE mission revision was accepted';
  EXCEPTION WHEN serialization_failure THEN
    NULL;
  END;
END;
$$;

RESET ROLE;

-- Even the table owner cannot rewrite or delete an event receipt.
DO $$
BEGIN
  BEGIN
    UPDATE private.evo_vilforge_mission_events
    SET event_hash = repeat('f',64)
    WHERE mission_id = 'astrion-inferno-r' AND revision = 0;
    RAISE EXCEPTION 'immutable VILFORGE event update unexpectedly succeeded';
  EXCEPTION WHEN insufficient_privilege THEN
    NULL;
  END;
END;
$$;

SET request.jwt.claims = '{"role":"authenticated"}';
SET ROLE authenticated;
DO $$
BEGIN
  BEGIN
    PERFORM public.evo_get_vilforge_mission('astrion-inferno-r');
    RAISE EXCEPTION 'authenticated role unexpectedly read the private VILFORGE ledger';
  EXCEPTION WHEN insufficient_privilege THEN
    NULL;
  END;
END;
$$;
RESET ROLE;
