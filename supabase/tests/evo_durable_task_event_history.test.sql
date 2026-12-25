-- The task snapshot is intentionally compact; recovery reads the append-only
-- event ledger and must receive a completeness signal with the full sequence.
BEGIN;
SELECT set_config('request.jwt.claim.role', 'service_role', true);

DO $test$
DECLARE
  task_id text := 'task-ledger-0001';
  snapshot jsonb;
  stored jsonb;
BEGIN
  snapshot := jsonb_build_object(
    'schemaVersion', 1,
    'taskId', task_id,
    'requestedBy', '00000000-0000-4000-8000-000000000001',
    'repository', 'Astrion-AGI/astrion-core',
    'baseRef', 'feat/astrion-racing-foundation',
    'state', 'queued',
    'revision', 0,
    'createdAt', '2026-12-25T12:00:00.000Z',
    'events', jsonb_build_array(jsonb_build_object(
      'revision', 0, 'from', null, 'to', 'queued', 'actor', 'owner',
      'message', 'Task accepted.', 'at', '2026-12-25T12:00:00.000Z'
    ))
  );
  PERFORM public.evo_create_engineering_task(snapshot);
  stored := public.evo_get_engineering_task(task_id);

  IF jsonb_array_length(stored->'task_event_history') <> 1
     OR (stored->>'task_event_history_complete')::boolean IS DISTINCT FROM true
     OR (stored->>'task_event_history_count')::integer <> 1
     OR (stored->'task_event_history'->0->>'revision')::integer <> 0 THEN
    RAISE EXCEPTION 'durable task event ledger was not returned as a complete revision chain';
  END IF;
END;
$test$;

ROLLBACK;
