-- Keep immutable engineering-task identity fields aligned with the durable row.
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
BEGIN
  IF coalesce(auth.role(), '') <> 'service_role' THEN
    RAISE EXCEPTION 'service role required' USING ERRCODE = '42501';
  END IF;
  IF jsonb_typeof(p_snapshot) <> 'object'
     OR jsonb_typeof(p_snapshot->'events') <> 'array'
     OR jsonb_array_length(p_snapshot->'events') < 1 THEN
    RAISE EXCEPTION 'valid task snapshot and event history required' USING ERRCODE = '22023';
  END IF;

  -- Lock and load the authoritative identity before validating the new snapshot.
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
  v_event := p_snapshot->'events'->(jsonb_array_length(p_snapshot->'events') - 1);

  IF p_snapshot->>'taskId' IS DISTINCT FROM p_task_id
     OR v_revision <> p_expected_revision + 1
     OR (v_event->>'revision')::integer <> v_revision
     OR v_event->>'to' IS DISTINCT FROM v_state THEN
    RAISE EXCEPTION 'task revision or latest event is inconsistent (task %, expected revision %, snapshot revision %, event revision %, event state %, snapshot state %)', p_snapshot->>'taskId', p_task_id, v_revision, v_event->>'revision', v_event->>'to', v_state USING ERRCODE = '22023';
  END IF;

  IF (p_snapshot->>'requestedBy')::uuid IS DISTINCT FROM v_row.requested_by
     OR p_snapshot->>'repository' IS DISTINCT FROM v_row.repository
     OR p_snapshot->>'baseRef' IS DISTINCT FROM v_row.base_ref
     OR (p_snapshot->>'objective') IS DISTINCT FROM (v_row.snapshot->>'objective') THEN
    RAISE EXCEPTION 'task owner, repository, base ref, and objective are immutable' USING ERRCODE = '22023';
  END IF;

  -- Preserve the complete append-only event sequence, including the 200-event rolling window.
  IF jsonb_array_length(v_row.snapshot->'events') >= 200 THEN
    v_expected_events := (v_row.snapshot->'events' - 0) || jsonb_build_array(v_event);
  ELSE
    v_expected_events := v_row.snapshot->'events' || jsonb_build_array(v_event);
  END IF;
  IF p_snapshot->'events' IS DISTINCT FROM v_expected_events THEN
    RAISE EXCEPTION 'task event history must be append-only' USING ERRCODE = '22023';
  END IF;

  -- Once approval is requested, the exact proposal bytes and hash cannot be replaced.
  IF (v_row.state = 'awaiting_approval'
      OR jsonb_array_length(coalesce(v_row.snapshot->'approvals', '[]'::jsonb)) > 0)
     AND (p_snapshot->'proposal' IS DISTINCT FROM v_row.snapshot->'proposal'
          OR p_snapshot->>'proposalHash' IS DISTINCT FROM v_row.snapshot->>'proposalHash') THEN
    RAISE EXCEPTION 'proposal is immutable after an approval has been requested' USING ERRCODE = '22023';
  END IF;

  v_old_approvals := coalesce(v_row.snapshot->'approvals', '[]'::jsonb);
  v_new_approvals := coalesce(p_snapshot->'approvals', '[]'::jsonb);
  IF jsonb_typeof(v_old_approvals) <> 'array' OR jsonb_typeof(v_new_approvals) <> 'array' THEN
    RAISE EXCEPTION 'approval history must be an array' USING ERRCODE = '22023';
  END IF;

  -- A worker may replace an execution lease only after the previous lease expires.
  IF v_row.state = 'executing' AND v_state = 'executing'
     AND v_row.snapshot->'result'->'executionClaim'
       IS DISTINCT FROM p_snapshot->'result'->'executionClaim' THEN
    IF v_event->>'actor' IS DISTINCT FROM 'evo-worker'
       OR jsonb_typeof(v_row.snapshot->'result'->'executionClaim'->'leaseExpiresAt') IS DISTINCT FROM 'number'
       OR (v_row.snapshot->'result'->'executionClaim'->>'leaseExpiresAt')::numeric >
          extract(epoch FROM now()) * 1000
       OR jsonb_typeof(p_snapshot->'result'->'executionClaim') IS DISTINCT FROM 'object'
       OR coalesce(p_snapshot->'result'->'executionClaim'->>'id', '') !~
          '^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$'
    IF jsonb_array_length(v_new_approvals) = jsonb_array_length(v_old_approvals) + 1
       AND v_new_approvals = v_old_approvals ||
         jsonb_build_array(v_new_approvals->(jsonb_array_length(v_new_approvals) - 1)) THEN
      -- Approval creation is append-only and binds to the already-persisted proposal.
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
              OR jsonb_typeof(p_snapshot->'result'->'executionClaim') IS DISTINCT FROM 'object'
              OR coalesce(p_snapshot->'result'->'executionClaim'->>'id', '') !~
                 '^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$'
         OR v_event->>'actor' IS DISTINCT FROM v_row.requested_by::text THEN
        RAISE EXCEPTION 'new approval must be owner-bound, exact-hash, unconsumed, and expire within 15 minutes' USING ERRCODE = '22023';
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
             OR (v_new_approval->>'consumedAt')::timestamptz <
                  (v_old_approval->>'at')::timestamptz
             OR (v_new_approval->>'consumedAt')::timestamptz > now()
             OR (v_new_approval->>'consumedAt')::timestamptz >
                  to_timestamp((v_old_approval->>'expiresAt')::double precision / 1000.0)
             OR to_timestamp((v_old_approval->>'expiresAt')::double precision / 1000.0) <= now()
             OR v_event->>'actor' IS DISTINCT FROM v_row.requested_by::text
             OR v_state <> 'executing' THEN
            RAISE EXCEPTION 'approval consumption must be one-time, owner-authorized, and before expiry' USING ERRCODE = '22023';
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

              OR jsonb_typeof(p_snapshot->'result'->'executionClaim'->'leaseExpiresAt') IS DISTINCT FROM 'number'
              OR (p_snapshot->'result'->'executionClaim'->>'leaseExpiresAt')::numeric <= extract(epoch FROM now()) * 1000
              OR (p_snapshot->'result'->'executionClaim'->>'leaseExpiresAt')::numeric >
                 extract(epoch FROM now()) * 1000 + 900000))
         OR v_event->>'actor' IS DISTINCT FROM v_row.requested_by::text THEN
        RAISE EXCEPTION 'new approval must be owner-bound, exact-hash, unconsumed, and expire within 15 minutes' USING ERRCODE = '22023';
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
             OR (v_new_approval->>'consumedAt')::timestamptz <
                  (v_old_approval->>'at')::timestamptz
             OR (v_new_approval->>'consumedAt')::timestamptz > now()
             OR (v_new_approval->>'consumedAt')::timestamptz >
                  to_timestamp((v_old_approval->>'expiresAt')::double precision / 1000.0)
             OR to_timestamp((v_old_approval->>'expiresAt')::double precision / 1000.0) <= now()
             OR v_event->>'actor' IS DISTINCT FROM v_row.requested_by::text
             OR v_state <> 'executing' THEN
            RAISE EXCEPTION 'approval consumption must be one-time, owner-authorized, and before expiry' USING ERRCODE = '22023';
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

       OR jsonb_typeof(p_snapshot->'result'->'executionClaim'->'leaseExpiresAt') IS DISTINCT FROM 'number'
       OR (p_snapshot->'result'->'executionClaim'->>'leaseExpiresAt')::numeric <= extract(epoch FROM now()) * 1000
       OR (p_snapshot->'result'->'executionClaim'->>'leaseExpiresAt')::numeric >
          extract(epoch FROM now()) * 1000 + 900000 THEN
      RAISE EXCEPTION 'execution lease can only be replaced after expiry with a fresh bounded claim' USING ERRCODE = '22023';
    END IF;
  END IF;

  IF v_new_approvals IS DISTINCT FROM v_old_approvals THEN
    IF jsonb_array_length(v_new_approvals) = jsonb_array_length(v_old_approvals) + 1
       AND v_new_approvals = v_old_approvals ||
         jsonb_build_array(v_new_approvals->(jsonb_array_length(v_new_approvals) - 1)) THEN
      -- Approval creation is append-only and binds to the already-persisted proposal.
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
              OR jsonb_typeof(p_snapshot->'result'->'executionClaim') IS DISTINCT FROM 'object'
              OR coalesce(p_snapshot->'result'->'executionClaim'->>'id', '') !~
                 '^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$'
         OR v_event->>'actor' IS DISTINCT FROM v_row.requested_by::text THEN
        RAISE EXCEPTION 'new approval must be owner-bound, exact-hash, unconsumed, and expire within 15 minutes' USING ERRCODE = '22023';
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
             OR (v_new_approval->>'consumedAt')::timestamptz <
                  (v_old_approval->>'at')::timestamptz
             OR (v_new_approval->>'consumedAt')::timestamptz > now()
             OR (v_new_approval->>'consumedAt')::timestamptz >
                  to_timestamp((v_old_approval->>'expiresAt')::double precision / 1000.0)
             OR to_timestamp((v_old_approval->>'expiresAt')::double precision / 1000.0) <= now()
             OR v_event->>'actor' IS DISTINCT FROM v_row.requested_by::text
             OR v_state <> 'executing' THEN
            RAISE EXCEPTION 'approval consumption must be one-time, owner-authorized, and before expiry' USING ERRCODE = '22023';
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

              OR jsonb_typeof(p_snapshot->'result'->'executionClaim'->'leaseExpiresAt') IS DISTINCT FROM 'number'
              OR (p_snapshot->'result'->'executionClaim'->>'leaseExpiresAt')::numeric <= extract(epoch FROM now()) * 1000
              OR (p_snapshot->'result'->'executionClaim'->>'leaseExpiresAt')::numeric >
                 extract(epoch FROM now()) * 1000 + 900000))
         OR v_event->>'actor' IS DISTINCT FROM v_row.requested_by::text THEN
        RAISE EXCEPTION 'new approval must be owner-bound, exact-hash, unconsumed, and expire within 15 minutes' USING ERRCODE = '22023';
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
             OR (v_new_approval->>'consumedAt')::timestamptz <
                  (v_old_approval->>'at')::timestamptz
             OR (v_new_approval->>'consumedAt')::timestamptz > now()
             OR (v_new_approval->>'consumedAt')::timestamptz >
                  to_timestamp((v_old_approval->>'expiresAt')::double precision / 1000.0)
             OR to_timestamp((v_old_approval->>'expiresAt')::double precision / 1000.0) <= now()
             OR v_event->>'actor' IS DISTINCT FROM v_row.requested_by::text
             OR v_state <> 'executing' THEN
            RAISE EXCEPTION 'approval consumption must be one-time, owner-authorized, and before expiry' USING ERRCODE = '22023';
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
