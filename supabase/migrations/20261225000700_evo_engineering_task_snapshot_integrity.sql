-- Keep immutable engineering-task identity, approval history, and execution claims
-- aligned with the authoritative row under one revision-checked database lock.
CREATE OR REPLACE FUNCTION public.evo_update_engineering_task(
  p_task_id text,
  p_expected_revision integer,
  p_snapshot jsonb
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, private, auth
AS $$
DECLARE
  v_event jsonb;
  v_row private.evo_engineering_tasks;
  v_revision integer;
  v_state text;
  v_expected_events jsonb;
  v_old_approvals jsonb;
  v_new_approvals jsonb;
  v_old_approval jsonb;
  v_new_approval jsonb;
  v_changed_approvals integer := 0;
  v_approval_index integer;
  v_new_claim jsonb;
  v_old_claim jsonb;
BEGIN
  IF coalesce(auth.role(), '') <> 'service_role' THEN
    RAISE EXCEPTION 'service role required' USING ERRCODE = '42501';
  END IF;
  IF jsonb_typeof(p_snapshot) IS DISTINCT FROM 'object'
     OR jsonb_typeof(p_snapshot->'events') IS DISTINCT FROM 'array'
     OR jsonb_array_length(p_snapshot->'events') < 1 THEN
    RAISE EXCEPTION 'valid task snapshot and event history required' USING ERRCODE = '22023';
  END IF;

  SELECT * INTO v_row
    FROM private.evo_engineering_tasks
   WHERE task_id = p_task_id
     AND revision = p_expected_revision
   FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'task revision conflict or task not found' USING ERRCODE = '40001';
  END IF;

  v_revision := (p_snapshot->>'revision')::integer;
  v_state := p_snapshot->>'state';
  v_event := (p_snapshot->'events')->(jsonb_array_length(p_snapshot->'events') - 1);

  IF p_snapshot->>'taskId' IS DISTINCT FROM p_task_id
     OR v_revision IS DISTINCT FROM p_expected_revision + 1
     OR (v_event->>'revision')::integer IS DISTINCT FROM v_revision
     OR v_event->>'to' IS DISTINCT FROM v_state THEN
    RAISE EXCEPTION 'task revision or latest event is inconsistent' USING ERRCODE = '22023';
  END IF;

  IF v_event->>'from' IS DISTINCT FROM v_row.state THEN
    RAISE EXCEPTION 'task event source state does not match the authoritative row' USING ERRCODE = '22023';
  END IF;

  IF NOT (
       (v_row.state = 'queued' AND v_state IN ('inspecting', 'cancelled'))
    OR (v_row.state = 'inspecting' AND v_state IN ('planning', 'blocked', 'failed', 'cancelled'))
    OR (v_row.state = 'planning' AND v_state IN ('awaiting_approval', 'blocked', 'failed', 'cancelled'))
    OR (v_row.state = 'awaiting_approval' AND v_state IN ('executing', 'planning', 'cancelled'))
    OR (v_row.state = 'executing' AND v_state IN ('executing', 'testing', 'blocked', 'failed', 'cancelled'))
    OR (v_row.state = 'testing' AND v_state IN ('testing', 'repairing', 'ready_for_review', 'blocked', 'failed', 'cancelled'))
    OR (v_row.state = 'repairing' AND v_state IN ('planning', 'testing', 'blocked', 'failed', 'cancelled'))
    OR (v_row.state = 'blocked' AND v_state IN ('inspecting', 'planning', 'cancelled'))
    OR (v_row.state = 'failed' AND v_state IN ('inspecting', 'cancelled'))
  ) THEN
    RAISE EXCEPTION 'illegal engineering task state transition: % -> %', v_row.state, v_state
      USING ERRCODE = '22023';
  END IF;

  IF (p_snapshot->>'requestedBy')::uuid IS DISTINCT FROM v_row.requested_by
     OR p_snapshot->>'repository' IS DISTINCT FROM v_row.repository
     OR p_snapshot->>'baseRef' IS DISTINCT FROM v_row.base_ref
     OR p_snapshot->>'objective' IS DISTINCT FROM v_row.snapshot->>'objective' THEN
    RAISE EXCEPTION 'task owner, repository, base ref, and objective are immutable' USING ERRCODE = '22023';
  END IF;

  IF jsonb_array_length(v_row.snapshot->'events') >= 200 THEN
    v_expected_events := (v_row.snapshot->'events' - 0) || jsonb_build_array(v_event);
  ELSE
    v_expected_events := v_row.snapshot->'events' || jsonb_build_array(v_event);
  END IF;
  IF p_snapshot->'events' IS DISTINCT FROM v_expected_events THEN
    RAISE EXCEPTION 'task event history must be append-only' USING ERRCODE = '22023';
  END IF;

  IF (v_row.state = 'awaiting_approval'
      OR jsonb_array_length(coalesce(v_row.snapshot->'approvals', '[]'::jsonb)) > 0)
     AND (p_snapshot->'proposal' IS DISTINCT FROM v_row.snapshot->'proposal'
          OR p_snapshot->>'proposalHash' IS DISTINCT FROM v_row.snapshot->>'proposalHash') THEN
    RAISE EXCEPTION 'proposal is immutable after an approval has been requested' USING ERRCODE = '22023';
  END IF;

  v_old_approvals := coalesce(v_row.snapshot->'approvals', '[]'::jsonb);
  v_new_approvals := coalesce(p_snapshot->'approvals', '[]'::jsonb);
  IF jsonb_typeof(v_old_approvals) IS DISTINCT FROM 'array'
     OR jsonb_typeof(v_new_approvals) IS DISTINCT FROM 'array' THEN
    RAISE EXCEPTION 'approval history must be an array' USING ERRCODE = '22023';
  END IF;

  -- A worker may replace an execution lease only after the previous lease expires.
  v_old_claim := v_row.snapshot->'result'->'executionClaim';
  v_new_claim := p_snapshot->'result'->'executionClaim';
  IF v_row.state = 'executing' AND v_state = 'executing'
     AND v_old_claim IS DISTINCT FROM v_new_claim THEN
    IF v_event->>'actor' IS DISTINCT FROM 'evo-worker'
       OR jsonb_typeof(v_old_claim->'leaseExpiresAt') IS DISTINCT FROM 'number'
       OR (v_old_claim->>'leaseExpiresAt')::numeric > extract(epoch FROM now()) * 1000
       OR jsonb_typeof(v_new_claim) IS DISTINCT FROM 'object'
       OR coalesce(v_new_claim->>'id', '') !~
          '^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$'
       OR jsonb_typeof(v_new_claim->'leaseExpiresAt') IS DISTINCT FROM 'number'
       OR (v_new_claim->>'leaseExpiresAt')::numeric <= extract(epoch FROM now()) * 1000
       OR (v_new_claim->>'leaseExpiresAt')::numeric > extract(epoch FROM now()) * 1000 + 900000 THEN
      RAISE EXCEPTION 'execution lease can only be replaced after expiry with a fresh bounded claim' USING ERRCODE = '22023';
    END IF;
  END IF;

  IF v_new_approvals IS DISTINCT FROM v_old_approvals THEN
    IF jsonb_array_length(v_new_approvals) = jsonb_array_length(v_old_approvals) + 1
       AND v_new_approvals = v_old_approvals ||
         jsonb_build_array(v_new_approvals->(jsonb_array_length(v_new_approvals) - 1)) THEN
      -- Approval creation and consumption may be one atomic owner-claim update.
      v_new_approval := v_new_approvals->(jsonb_array_length(v_new_approvals) - 1);
      IF v_row.state <> 'awaiting_approval'
         OR v_new_approval->>'scope' IS DISTINCT FROM 'exact-code-task'
         OR v_new_approval->>'approvedBy' IS DISTINCT FROM v_row.requested_by::text
         OR v_new_approval->>'taskHash' IS DISTINCT FROM v_row.snapshot->>'proposalHash'
         OR jsonb_typeof(v_new_approval->'consumed') IS DISTINCT FROM 'boolean'
         OR jsonb_typeof(v_new_approval->'expiresAt') IS DISTINCT FROM 'number'
         OR v_new_approval->>'at' IS NULL
         OR (v_new_approval->>'at')::timestamptz > now()
         OR (v_new_approval->>'expiresAt')::numeric <= extract(epoch FROM (v_new_approval->>'at')::timestamptz) * 1000
         OR (v_new_approval->>'expiresAt')::numeric > extract(epoch FROM (v_new_approval->>'at')::timestamptz) * 1000 + 900000
         OR (v_new_approval->>'expiresAt')::numeric <= extract(epoch FROM now()) * 1000
         OR ((v_new_approval->>'consumed')::boolean = false AND
             (v_state <> 'awaiting_approval' OR v_new_approval ? 'consumedAt'))
         OR ((v_new_approval->>'consumed')::boolean = true AND
             (v_state <> 'executing'
              OR v_new_approval->>'consumedAt' IS NULL
              OR (v_new_approval->>'consumedAt')::timestamptz < (v_new_approval->>'at')::timestamptz
              OR (v_new_approval->>'consumedAt')::timestamptz > now()
              OR (v_new_approval->>'consumedAt')::timestamptz >
                 to_timestamp((v_new_approval->>'expiresAt')::double precision / 1000.0)
              OR jsonb_typeof(v_new_claim) IS DISTINCT FROM 'object'
              OR coalesce(v_new_claim->>'id', '') !~
                 '^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$'
              OR jsonb_typeof(v_new_claim->'leaseExpiresAt') IS DISTINCT FROM 'number'
              OR (v_new_claim->>'leaseExpiresAt')::numeric <= extract(epoch FROM now()) * 1000
              OR (v_new_claim->>'leaseExpiresAt')::numeric > extract(epoch FROM now()) * 1000 + 900000))
         OR v_event->>'actor' IS DISTINCT FROM v_row.requested_by::text THEN
        RAISE EXCEPTION 'new approval must be owner-bound, exact-hash, and have a valid bounded execution claim' USING ERRCODE = '22023';
      END IF;
    ELSIF jsonb_array_length(v_new_approvals) = jsonb_array_length(v_old_approvals) THEN
      -- The only in-place approval mutation allowed is one-time consumption.
      FOR v_approval_index IN 0..jsonb_array_length(v_old_approvals) - 1 LOOP
        v_old_approval := v_old_approvals->v_approval_index;
        v_new_approval := v_new_approvals->v_approval_index;
        IF v_old_approval IS DISTINCT FROM v_new_approval THEN
          v_changed_approvals := v_changed_approvals + 1;
          IF v_old_approval - 'consumed' - 'consumedAt'
               IS DISTINCT FROM v_new_approval - 'consumed' - 'consumedAt'
             OR (v_old_approval->>'consumed')::boolean IS DISTINCT FROM false
             OR (v_new_approval->>'consumed')::boolean IS DISTINCT FROM true
             OR v_new_approval->>'approvedBy' IS DISTINCT FROM v_row.requested_by::text
             OR v_new_approval->>'taskHash' IS DISTINCT FROM v_row.snapshot->>'proposalHash'
             OR v_new_approval->>'consumedAt' IS NULL
             OR (v_new_approval->>'consumedAt')::timestamptz < (v_old_approval->>'at')::timestamptz
             OR (v_new_approval->>'consumedAt')::timestamptz > now()
             OR (v_new_approval->>'consumedAt')::timestamptz >
                to_timestamp((v_old_approval->>'expiresAt')::double precision / 1000.0)
             OR to_timestamp((v_old_approval->>'expiresAt')::double precision / 1000.0) <= now()
             OR v_event->>'actor' IS DISTINCT FROM v_row.requested_by::text
             OR v_state <> 'executing'
             OR jsonb_typeof(v_new_claim) IS DISTINCT FROM 'object'
             OR coalesce(v_new_claim->>'id', '') !~
                '^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$'
             OR jsonb_typeof(v_new_claim->'leaseExpiresAt') IS DISTINCT FROM 'number'
             OR (v_new_claim->>'leaseExpiresAt')::numeric <= extract(epoch FROM now()) * 1000
             OR (v_new_claim->>'leaseExpiresAt')::numeric > extract(epoch FROM now()) * 1000 + 900000 THEN
            RAISE EXCEPTION 'approval consumption must be one-time, owner-authorized, and have a valid execution claim' USING ERRCODE = '22023';
          END IF;
        END IF;
      END LOOP;
      IF v_changed_approvals <> 1 THEN
        RAISE EXCEPTION 'exactly one approval may be consumed per task transition' USING ERRCODE = '22023';
      END IF;
    ELSE
      RAISE EXCEPTION 'approval history cannot be removed, reordered, or rewritten' USING ERRCODE = '22023';
    END IF;
  END IF;

  UPDATE private.evo_engineering_tasks
     SET state = v_state,
         revision = v_revision,
         snapshot = p_snapshot,
         last_error = CASE WHEN v_state IN ('blocked','failed') THEN p_snapshot->>'error' ELSE NULL END,
         updated_at = now()
   WHERE task_id = p_task_id
     AND revision = p_expected_revision
   RETURNING * INTO v_row;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'task revision conflict or task not found' USING ERRCODE = '40001';
  END IF;

  INSERT INTO private.evo_engineering_task_events(task_id, revision, event)
  VALUES (p_task_id, v_revision, v_event);
  RETURN to_jsonb(v_row);
END;
$$;

REVOKE ALL ON FUNCTION public.evo_update_engineering_task(text, integer, jsonb)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.evo_update_engineering_task(text, integer, jsonb)
  TO service_role;
