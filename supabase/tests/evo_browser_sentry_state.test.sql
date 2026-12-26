-- Durable browser SENTRY state: service-role-only, owner-keyed, optimistic revisions.
-- Synthetic identities and snapshots only. Run after all repository migrations.
BEGIN;

DO $$
BEGIN
  IF to_regprocedure('auth.role()') IS NULL THEN
    EXECUTE $fn$
      CREATE FUNCTION auth.role() RETURNS text
      LANGUAGE sql STABLE
      AS $body$ SELECT coalesce(current_setting('request.jwt.claim.role', true), '') $body$
    $fn$;
  END IF;
END;
$$;

DO $$
BEGIN
  IF NOT (SELECT relrowsecurity FROM pg_class WHERE oid = 'private.evo_browser_sentry_state'::regclass) THEN
    RAISE EXCEPTION 'Browser SENTRY state table must have RLS enabled.';
  END IF;
  IF has_table_privilege('anon', 'private.evo_browser_sentry_state', 'SELECT')
     OR has_table_privilege('authenticated', 'private.evo_browser_sentry_state', 'SELECT')
     OR has_table_privilege('authenticated', 'private.evo_browser_sentry_state', 'INSERT')
     OR has_table_privilege('authenticated', 'private.evo_browser_sentry_state', 'UPDATE') THEN
    RAISE EXCEPTION 'Browser SENTRY state table is exposed to client roles.';
  END IF;
  IF NOT has_table_privilege('service_role', 'private.evo_browser_sentry_state', 'SELECT')
     OR NOT has_table_privilege('service_role', 'private.evo_browser_sentry_state', 'INSERT')
     OR NOT has_table_privilege('service_role', 'private.evo_browser_sentry_state', 'UPDATE') THEN
    RAISE EXCEPTION 'Service role is missing browser SENTRY state table privileges.';
  END IF;
  IF has_function_privilege('anon', 'public.evo_get_browser_sentry_state(uuid)', 'EXECUTE')
     OR has_function_privilege('authenticated', 'public.evo_get_browser_sentry_state(uuid)', 'EXECUTE')
     OR has_function_privilege('anon', 'public.evo_save_browser_sentry_state(uuid,bigint,jsonb)', 'EXECUTE')
     OR has_function_privilege('authenticated', 'public.evo_save_browser_sentry_state(uuid,bigint,jsonb)', 'EXECUTE')
     OR NOT has_function_privilege('service_role', 'public.evo_get_browser_sentry_state(uuid)', 'EXECUTE')
     OR NOT has_function_privilege('service_role', 'public.evo_save_browser_sentry_state(uuid,bigint,jsonb)', 'EXECUTE') THEN
    RAISE EXCEPTION 'Browser SENTRY RPC privileges are not service-role-only.';
  END IF;
END;
$$;

SET LOCAL ROLE service_role;
SELECT set_config('request.jwt.claim.role', 'service_role', true);

DO $$
DECLARE
  owner_a constant uuid := '41111111-1111-4111-8111-111111111111';
  owner_b constant uuid := '42222222-2222-4222-8222-222222222222';
  saved_a jsonb;
  saved_b jsonb;
  loaded_a jsonb;
  loaded_b jsonb;
  conflict_rejected boolean := false;
BEGIN
  saved_a := public.evo_save_browser_sentry_state(owner_a, 0,
    '{"schemaVersion":2,"evidence":[{"ref":"a-only"}],"failures":[],"calibration":[]}'::jsonb);
  saved_b := public.evo_save_browser_sentry_state(owner_b, 0,
    '{"schemaVersion":2,"evidence":[{"ref":"b-only"}],"failures":[],"calibration":[]}'::jsonb);
  IF (saved_a->>'revision')::bigint <> 1 OR (saved_b->>'revision')::bigint <> 1 THEN
    RAISE EXCEPTION 'Initial browser SENTRY snapshots must start at revision one.';
  END IF;

  loaded_a := public.evo_get_browser_sentry_state(owner_a);
  loaded_b := public.evo_get_browser_sentry_state(owner_b);
  IF loaded_a->'snapshot'->'evidence'->0->>'ref' <> 'a-only'
     OR loaded_b->'snapshot'->'evidence'->0->>'ref' <> 'b-only' THEN
    RAISE EXCEPTION 'Browser SENTRY snapshots crossed owner boundaries.';
  END IF;

  saved_a := public.evo_save_browser_sentry_state(owner_a, 1,
    '{"schemaVersion":2,"evidence":[{"ref":"a-only"},{"ref":"a-second"}],"failures":[],"calibration":[]}'::jsonb);
  IF (saved_a->>'revision')::bigint <> 2 THEN
    RAISE EXCEPTION 'Browser SENTRY snapshot revision did not advance.';
  END IF;
  loaded_b := public.evo_get_browser_sentry_state(owner_b);
  IF (loaded_b->>'revision')::bigint <> 1
     OR loaded_b->'snapshot'->'evidence'->0->>'ref' <> 'b-only' THEN
    RAISE EXCEPTION 'Updating one owner changed another owner SENTRY snapshot.';
  END IF;

  BEGIN
    PERFORM public.evo_save_browser_sentry_state(owner_a, 1,
      '{"schemaVersion":2,"evidence":[],"failures":[],"calibration":[]}'::jsonb);
  EXCEPTION WHEN SQLSTATE '40001' THEN
    conflict_rejected := true;
  END;
  IF NOT conflict_rejected THEN
    RAISE EXCEPTION 'Stale browser SENTRY revision was not rejected.';
  END IF;
END;
$$;

RESET ROLE;
ROLLBACK;
