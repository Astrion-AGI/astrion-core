-- Separate lifecycle claims from execution-recovery claims.
-- This prevents the read-only planning lifecycle from consuming the stricter write-recovery budget.
ALTER TABLE private.evo_engineering_task_lease_events
  DROP CONSTRAINT IF EXISTS evo_engineering_task_lease_events_event_type_check;
ALTER TABLE private.evo_engineering_task_lease_events
  ADD CONSTRAINT evo_engineering_task_lease_events_event_type_check
  CHECK (event_type IN ('claimed','lifecycle_claimed','heartbeat','released'));

-- Extend the fenced worker claim lane to safely advance non-writing lifecycle states.
-- Code proposals remain provider-gated; code writes still require exact owner approval.
CREATE OR REPLACE FUNCTION public.evo_claim_engineering_task(p_worker text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, private, auth
AS $$
DECLARE
  v_row private.evo_engineering_tasks;
  v_lease_history jsonb;
  v_lease_history_count integer;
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
    WHERE state IN ('queued','inspecting','planning','repairing','executing','testing')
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
  VALUES (
    v_row.task_id,
    p_worker,
    CASE WHEN v_row.state IN ('queued','inspecting','planning','repairing') THEN 'lifecycle_claimed' ELSE 'claimed' END,
    v_row.lease_expires_at
  );

  SELECT count(*)::integer
  INTO v_lease_history_count
  FROM private.evo_engineering_task_lease_events
  WHERE task_id = v_row.task_id;

  SELECT coalesce(
    jsonb_agg(
      jsonb_build_object(
        'event_type', recent.event_type,
        'created_at', recent.created_at
      )
      ORDER BY recent.created_at, recent.id
    ),
    '[]'::jsonb
  )
  INTO v_lease_history
  FROM (
    SELECT id, event_type, created_at
    FROM private.evo_engineering_task_lease_events
    WHERE task_id = v_row.task_id
    ORDER BY created_at DESC, id DESC
    LIMIT 100
  ) AS recent;

  -- Keep the task row's existing fields intact and append a bounded, auditable
  -- lease history. The completeness flag prevents a truncated log from being
  -- mistaken for the full retry history by the recovery supervisor.
  RETURN to_jsonb(v_row) || jsonb_build_object(
    'lease_history', v_lease_history,
    'lease_history_complete', v_lease_history_count <= 100,
    'lease_history_count', v_lease_history_count
  );
END;
$$;



CREATE OR REPLACE FUNCTION public.evo_check_engineering_schema_compatibility()
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog
AS $$
DECLARE
  v_required text[] := ARRAY[
    '20261225153000','20261225154000','20261225155000',
    '20261225161000','20261225170000','20261225180000','20261225181000'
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
      INTO v_applied USING v_required;
    EXCEPTION WHEN OTHERS THEN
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

