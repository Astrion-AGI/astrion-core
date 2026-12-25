BEGIN;

DO $$
DECLARE
  rejected boolean := false;
BEGIN
  PERFORM set_config('request.jwt.claim.role', 'service_role', true);
  PERFORM set_config('request.jwt.claims', '{"role":"service_role"}', true);
  BEGIN
    PERFORM public.evo_authorize_hosted_worker_wake(gen_random_uuid());
  EXCEPTION WHEN insufficient_privilege THEN
    rejected := true;
  END;
  IF NOT rejected THEN
    RAISE EXCEPTION 'Unauthenticated service-role context was allowed to authorize a worker wake.';
  END IF;
END;
$$;

ROLLBACK;
