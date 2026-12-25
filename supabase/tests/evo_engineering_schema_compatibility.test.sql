-- Regression tests for the fail-closed hosted engineering schema probe.
BEGIN;

CREATE SCHEMA IF NOT EXISTS supabase_migrations;
DROP TABLE IF EXISTS supabase_migrations.schema_migrations;
SELECT set_config('request.jwt.claim.role', 'service_role', true);

DO $compat$
DECLARE
  result jsonb;
BEGIN
  result := public.evo_check_engineering_schema_compatibility();
  IF (result->>'compatible')::boolean IS DISTINCT FROM false
     OR (result->>'registry_available')::boolean IS DISTINCT FROM false
     OR jsonb_array_length(result->'missing_versions') <> 7 THEN
    RAISE EXCEPTION 'unavailable migration registry must fail closed';
  END IF;
END;
$compat$;

CREATE TABLE supabase_migrations.schema_migrations (
  version text PRIMARY KEY
);

DO $compat$
DECLARE
  result jsonb;
BEGIN
  result := public.evo_check_engineering_schema_compatibility();
  IF (result->>'compatible')::boolean IS DISTINCT FROM false
     OR (result->>'registry_available')::boolean IS DISTINCT FROM true
     OR jsonb_array_length(result->'missing_versions') <> 7 THEN
    RAISE EXCEPTION 'empty migration registry must report five missing versions';
  END IF;
END;
$compat$;

INSERT INTO supabase_migrations.schema_migrations(version) VALUES
  ('20261225153000'),
  ('20261225154000'),
  ('20261225155000'),
  ('20261225161000'),
  ('20261225170000'),
  ('20261225180000'),
  ('20261225181000');

DO $$
DECLARE
  result jsonb;
BEGIN
  result := public.evo_check_engineering_schema_compatibility();
  IF (result->>'compatible')::boolean IS DISTINCT FROM true
     OR jsonb_array_length(result->'missing_versions') <> 0
     OR jsonb_array_length(result->'applied_versions') <> 7 THEN
    RAISE EXCEPTION 'complete migration registry must report compatible';
  END IF;
END;
$$;

DO $$
BEGIN
  IF has_function_privilege('anon', 'public.evo_check_engineering_schema_compatibility()', 'EXECUTE') THEN
    RAISE EXCEPTION 'anonymous role must not execute schema compatibility probe';
  END IF;
  IF NOT has_function_privilege('service_role', 'public.evo_check_engineering_schema_compatibility()', 'EXECUTE') THEN
    RAISE EXCEPTION 'service_role must execute schema compatibility probe';
  END IF;
END;
$$;

SELECT set_config('request.jwt.claim.role', 'anon', true);
DO $$
BEGIN
  BEGIN
    PERFORM public.evo_check_engineering_schema_compatibility();
    RAISE EXCEPTION 'non-service role unexpectedly executed compatibility probe';
  EXCEPTION WHEN insufficient_privilege THEN
    NULL;
  END;
END;
$$;

ROLLBACK;
