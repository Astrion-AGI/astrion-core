-- Fail-closed compatibility probe for the hosted engineering worker.
-- This reports migration-registry evidence only; it does not mutate production.

CREATE OR REPLACE FUNCTION public.evo_check_engineering_schema_compatibility()
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog
AS $$
DECLARE
  v_required text[] := ARRAY[
    '20261225153000',
    '20261225154000',
    '20261225155000',
    '20261225161000',
    '20261225170000'
  ];
  v_applied text[] := ARRAY[]::text[];
  v_missing text[] := ARRAY[]::text[];
  v_registry_available boolean := false;
BEGIN
  IF coalesce(current_setting('request.jwt.claim.role', true), '') <> 'service_role' THEN
    RAISE EXCEPTION 'service role required' USING ERRCODE = '42501';
  END IF;

  v_registry_available := to_regclass('supabase_migrations.schema_migrations') IS NOT NULL;
  IF v_registry_available THEN
    BEGIN
      EXECUTE
        'SELECT coalesce(array_agg(version::text ORDER BY version::text), ARRAY[]::text[]) ' ||
        'FROM supabase_migrations.schema_migrations WHERE version::text = ANY ($1)'
      INTO v_applied
      USING v_required;
    EXCEPTION WHEN OTHERS THEN
      -- Missing/inaccessible/incompatible registry must never be treated as ready.
      v_registry_available := false;
      v_applied := ARRAY[]::text[];
    END;
  END IF;

  SELECT coalesce(array_agg(required_version ORDER BY required_version), ARRAY[]::text[])
  INTO v_missing
  FROM unnest(v_required) AS required(required_version)
  WHERE NOT (required.required_version = ANY (v_applied));

  RETURN jsonb_build_object(
    'compatible', v_registry_available AND cardinality(v_missing) = 0,
    'registry_available', v_registry_available,
    'required_versions', to_jsonb(v_required),
    'applied_versions', to_jsonb(v_applied),
    'missing_versions', to_jsonb(v_missing)
  );
END;
$$;

REVOKE ALL ON FUNCTION public.evo_check_engineering_schema_compatibility() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.evo_check_engineering_schema_compatibility() TO service_role;

COMMENT ON FUNCTION public.evo_check_engineering_schema_compatibility() IS
  'Read-only fail-closed migration compatibility probe for hosted E.V.O. engineering; service_role only.';
