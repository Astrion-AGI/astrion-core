-- Read-only, authenticated owner feed for recent E.V.O. engineering tasks.
-- Returns bounded summaries only; private task snapshots and event rows remain hidden.
CREATE OR REPLACE FUNCTION public.evo_list_owner_engineering_tasks(p_limit integer DEFAULT 20)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, private, public, auth
AS $function$
DECLARE
  caller uuid := auth.uid();
  task_feed jsonb;
BEGIN
  IF caller IS NULL THEN
    RAISE EXCEPTION 'Authentication required.' USING ERRCODE = '42501';
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM public.memberships
    WHERE user_id = caller AND role = 'owner'
  ) THEN
    RAISE EXCEPTION 'An ASTRION workspace owner membership is required.' USING ERRCODE = '42501';
  END IF;

  IF p_limit IS NULL OR p_limit < 1 OR p_limit > 50 THEN
    RAISE EXCEPTION 'Task feed limit must be between 1 and 50.' USING ERRCODE = '22023';
  END IF;

  SELECT coalesce(
    jsonb_agg(
      jsonb_build_object(
        'taskId', task_id,
        'state', state,
        'revision', revision,
        'objective', snapshot->>'objective',
        'baseRef', base_ref,
        'createdAt', created_at,
        'updatedAt', updated_at,
        'blockedReason', CASE
          WHEN state = 'blocked' THEN coalesce(
            snapshot->>'error',
            snapshot #>> '{result,lifecyclePause,reason}',
            snapshot #>> '{result,recovery,reason}'
          )
          ELSE NULL
        END,
        'progressMessage', snapshot #>> ARRAY[
          'events',
          (jsonb_array_length(coalesce(snapshot->'events', '[]'::jsonb)) - 1)::text,
          'message'
        ]
      )
      ORDER BY updated_at DESC, created_at DESC
    ),
    '[]'::jsonb
  )
  INTO task_feed
  FROM (
    SELECT task_id, state, revision, snapshot, base_ref, created_at, updated_at
    FROM private.evo_engineering_tasks
    WHERE requested_by = caller
    ORDER BY updated_at DESC, created_at DESC
    LIMIT p_limit
  ) AS recent_tasks;

  RETURN task_feed;
END;
$function$;

REVOKE ALL ON FUNCTION public.evo_list_owner_engineering_tasks(integer) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.evo_list_owner_engineering_tasks(integer) TO authenticated;
COMMENT ON FUNCTION public.evo_list_owner_engineering_tasks(integer) IS
  'Returns up to 50 recent task summaries belonging only to auth.uid() after owner-membership verification.';
