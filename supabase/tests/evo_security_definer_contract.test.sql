-- Every public E.V.O. SECURITY DEFINER function must pin its search_path
-- and must not be callable by anonymous API clients. Authenticated owner RPCs
-- remain allowed where their function body enforces auth.uid() and ownership.
BEGIN;

DO $$
DECLARE
  unsafe_functions text;
BEGIN
  SELECT string_agg(
    p.proname || '(' || pg_get_function_identity_arguments(p.oid) || ')',
    ', ' ORDER BY p.proname, pg_get_function_identity_arguments(p.oid)
  )
  INTO unsafe_functions
  FROM pg_proc p
  JOIN pg_namespace n ON n.oid = p.pronamespace
  WHERE n.nspname = 'public'
    AND p.proname LIKE 'evo\_%' ESCAPE '\'
    AND p.prosecdef
    AND NOT EXISTS (
      SELECT 1
      FROM unnest(coalesce(p.proconfig, ARRAY[]::text[])) AS cfg(setting)
      WHERE cfg.setting LIKE 'search_path=%'
    );

  IF unsafe_functions IS NOT NULL THEN
    RAISE EXCEPTION 'E.V.O. SECURITY DEFINER functions without a pinned search_path: %', unsafe_functions;
  END IF;

  SELECT string_agg(
    p.proname || '(' || pg_get_function_identity_arguments(p.oid) || ')',
    ', ' ORDER BY p.proname, pg_get_function_identity_arguments(p.oid)
  )
  INTO unsafe_functions
  FROM pg_proc p
  JOIN pg_namespace n ON n.oid = p.pronamespace
  WHERE n.nspname = 'public'
    AND p.proname LIKE 'evo\_%' ESCAPE '\'
    AND p.prosecdef
    AND has_function_privilege('anon', p.oid, 'EXECUTE');

  IF unsafe_functions IS NOT NULL THEN
    RAISE EXCEPTION 'Anonymous role can execute E.V.O. SECURITY DEFINER functions: %', unsafe_functions;
  END IF;
END;
$$;

ROLLBACK;
