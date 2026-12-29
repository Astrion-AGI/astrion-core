-- Durable, owner-scoped E.V.O. engineering task snapshots and append-only events.
CREATE TABLE IF NOT EXISTS private.evo_engineering_tasks (
  task_id text PRIMARY KEY CHECK (task_id ~ '^[a-z0-9][a-z0-9-]{7,63}$'),
  requested_by uuid NOT NULL,
  repository text NOT NULL CHECK (repository ~ '^[A-Za-z0-9_.-]+/[A-Za-z0-9_.-]+$'),
  base_ref text NOT NULL CHECK (length(base_ref) BETWEEN 1 AND 120),
  state text NOT NULL CHECK (state IN (
    'queued','inspecting','planning','awaiting_approval','executing',
    'testing','repairing','ready_for_review','blocked','failed','cancelled'
  )),
  revision integer NOT NULL DEFAULT 0 CHECK (revision >= 0),
  snapshot jsonb NOT NULL CHECK (jsonb_typeof(snapshot) = 'object'),
  lease_owner text,
  lease_expires_at timestamptz,
  last_error text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CHECK ((lease_owner IS NULL) = (lease_expires_at IS NULL)),
  CHECK (snapshot->>'taskId' = task_id),
  CHECK ((snapshot->>'revision')::integer = revision),
  CHECK (snapshot->>'state' = state)
);

CREATE INDEX IF NOT EXISTS evo_engineering_tasks_state_updated_idx
  ON private.evo_engineering_tasks (state, updated_at DESC);

CREATE TABLE IF NOT EXISTS private.evo_engineering_task_events (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  task_id text NOT NULL REFERENCES private.evo_engineering_tasks(task_id) ON DELETE RESTRICT,
  revision integer NOT NULL CHECK (revision >= 0),
  event jsonb NOT NULL CHECK (jsonb_typeof(event) = 'object'),
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (task_id, revision)
);

CREATE INDEX IF NOT EXISTS evo_engineering_task_events_task_idx
  ON private.evo_engineering_task_events (task_id, revision);

ALTER TABLE private.evo_engineering_tasks ENABLE ROW LEVEL SECURITY;
ALTER TABLE private.evo_engineering_task_events ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON private.evo_engineering_tasks FROM PUBLIC, anon, authenticated;
REVOKE ALL ON private.evo_engineering_task_events FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE ON private.evo_engineering_tasks TO service_role;
GRANT SELECT, INSERT ON private.evo_engineering_task_events TO service_role;
GRANT USAGE, SELECT ON SEQUENCE private.evo_engineering_task_events_id_seq TO service_role;

CREATE OR REPLACE FUNCTION public.evo_create_engineering_task(p_snapshot jsonb)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, private, auth
AS $$
DECLARE
  v_task_id text;
  v_owner uuid;
  v_repository text;
  v_base_ref text;
  v_state text;
  v_revision integer;
  v_event jsonb;
  v_row private.evo_engineering_tasks;
BEGIN
  IF coalesce(auth.role(), '') <> 'service_role' THEN
    RAISE EXCEPTION 'service role required' USING ERRCODE = '42501';
  END IF;
  IF jsonb_typeof(p_snapshot) <> 'object' OR jsonb_typeof(p_snapshot->'events') <> 'array'
     OR jsonb_array_length(p_snapshot->'events') < 1 THEN
    RAISE EXCEPTION 'valid task snapshot and initial event required' USING ERRCODE = '22023';
  END IF;
  v_task_id := p_snapshot->>'taskId';
  v_owner := (p_snapshot->>'requestedBy')::uuid;
  v_repository := p_snapshot->>'repository';
  v_base_ref := p_snapshot->>'baseRef';
  v_state := p_snapshot->>'state';
  v_revision := (p_snapshot->>'revision')::integer;
  v_event := p_snapshot->'events'->0;
  IF v_revision <> 0 OR v_state <> 'queued' OR (v_event->>'revision')::integer <> 0 THEN
    RAISE EXCEPTION 'new task must start at revision zero in queued state' USING ERRCODE = '22023';
  END IF;
  INSERT INTO private.evo_engineering_tasks(task_id, requested_by, repository, base_ref, state, revision, snapshot)
  VALUES (v_task_id, v_owner, v_repository, v_base_ref, v_state, v_revision, p_snapshot)
  RETURNING * INTO v_row;
  INSERT INTO private.evo_engineering_task_events(task_id, revision, event)
  VALUES (v_task_id, 0, v_event);
  RETURN to_jsonb(v_row);
END;
$$;

CREATE OR REPLACE FUNCTION public.evo_update_engineering_task(p_task_id text, p_expected_revision integer, p_snapshot jsonb)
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
BEGIN
  IF coalesce(auth.role(), '') <> 'service_role' THEN
    RAISE EXCEPTION 'service role required' USING ERRCODE = '42501';
  END IF;
  IF jsonb_typeof(p_snapshot) <> 'object' OR jsonb_typeof(p_snapshot->'events') <> 'array'
     OR jsonb_array_length(p_snapshot->'events') < 1 THEN
    RAISE EXCEPTION 'valid task snapshot and event history required' USING ERRCODE = '22023';
  END IF;
  v_revision := (p_snapshot->>'revision')::integer;
  v_state := p_snapshot->>'state';
  v_event := p_snapshot->'events'->(jsonb_array_length(p_snapshot->'events') - 1);
  IF p_snapshot->>'taskId' <> p_task_id OR v_revision <> p_expected_revision + 1
     OR (v_event->>'revision')::integer <> v_revision OR v_event->>'to' <> v_state THEN
    RAISE EXCEPTION 'task revision or latest event is inconsistent' USING ERRCODE = '22023';
  END IF;
  UPDATE private.evo_engineering_tasks
     SET state = v_state,
         revision = v_revision,
         snapshot = p_snapshot,
         last_error = CASE WHEN v_state IN ('blocked','failed') THEN p_snapshot->>'error' ELSE NULL END,
         updated_at = now()
   WHERE task_id = p_task_id AND revision = p_expected_revision
   RETURNING * INTO v_row;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'task revision conflict or task not found' USING ERRCODE = '40001';
  END IF;
  INSERT INTO private.evo_engineering_task_events(task_id, revision, event)
  VALUES (p_task_id, v_revision, v_event);
  RETURN to_jsonb(v_row);
END;
$$;

REVOKE ALL ON FUNCTION public.evo_create_engineering_task(jsonb) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.evo_update_engineering_task(text, integer, jsonb) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.evo_create_engineering_task(jsonb) TO service_role;
GRANT EXECUTE ON FUNCTION public.evo_update_engineering_task(text, integer, jsonb) TO service_role;

CREATE OR REPLACE FUNCTION public.evo_get_engineering_task(p_task_id text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, private, auth
AS $$
DECLARE
  v_row private.evo_engineering_tasks;
BEGIN
  IF coalesce(auth.role(), '') <> 'service_role' THEN
    RAISE EXCEPTION 'service role required' USING ERRCODE = '42501';
  END IF;
  SELECT * INTO v_row FROM private.evo_engineering_tasks WHERE task_id = p_task_id;
  IF NOT FOUND THEN RETURN NULL; END IF;
  RETURN to_jsonb(v_row);
END;
$$;

REVOKE ALL ON FUNCTION public.evo_get_engineering_task(text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.evo_get_engineering_task(text) TO service_role;

-- Extend the authenticated owner queue with the separately confirmed lifecycle commands.
ALTER TABLE private.evo_control_commands
  DROP CONSTRAINT IF EXISTS evo_control_commands_command_check;

ALTER TABLE private.evo_control_commands
  ADD CONSTRAINT evo_control_commands_command_check
  CHECK (command = ANY (ARRAY[
    'start','status','stop','navigate','inspect','plan','prepare','execute',
    'github_status','github_repositories','github_issues','github_pulls','github_workflows',
    'workspace_status','workspace_read','workspace_apply','workspace_test',
    'code_generate','code_repair',
    'codespaces_status','codespaces_start','codespaces_stop','codespaces_restart',
    'engineering_task_create','engineering_task_get','engineering_task_transition','engineering_task_attach','engineering_task_approve'
  ]::text[]));

CREATE OR REPLACE FUNCTION public.evo_enqueue_workspace_command(p_command text, p_payload jsonb DEFAULT '{}'::jsonb)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public, private
AS $function$
DECLARE
  caller uuid := auth.uid();
  new_id uuid;
BEGIN
  IF caller IS NULL THEN
    RAISE EXCEPTION 'Authentication required.' USING ERRCODE = '42501';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.memberships WHERE user_id = caller AND role = 'owner') THEN
    RAISE EXCEPTION 'An ASTRION workspace membership is required.' USING ERRCODE = '42501';
  END IF;
  IF p_command <> ALL(ARRAY[
    'workspace_status','workspace_read','workspace_apply','workspace_test',
    'code_generate','code_repair',
    'codespaces_status','codespaces_start','codespaces_stop','codespaces_restart',
    'engineering_task_create','engineering_task_get','engineering_task_transition','engineering_task_attach','engineering_task_approve'
  ]::text[]) THEN
    RAISE EXCEPTION 'Unsupported workspace command.' USING ERRCODE = '22023';
  END IF;
  IF p_payload IS NULL OR jsonb_typeof(p_payload) <> 'object' OR octet_length(p_payload::text) > 2000000 THEN
    RAISE EXCEPTION 'Workspace command payload is invalid or too large.' USING ERRCODE = '22023';
  END IF;
  IF p_command IN ('codespaces_status','codespaces_start','codespaces_stop','codespaces_restart') AND p_payload <> '{}'::jsonb THEN
    RAISE EXCEPTION 'Codespaces lifecycle commands accept no caller-supplied payload.' USING ERRCODE = '22023';
  END IF;
  INSERT INTO private.evo_control_commands(command, payload, requested_by)
  VALUES (p_command, p_payload, caller)
  RETURNING id INTO new_id;
  RETURN new_id;
END;
$function$;

REVOKE ALL ON FUNCTION public.evo_enqueue_workspace_command(text, jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.evo_enqueue_workspace_command(text, jsonb) TO authenticated;

-- Keep authenticated command polling aligned with the complete owner queue.
-- The earlier proposal migration only exposed the six original workspace commands,
-- which made newer engineering and Codespaces commands enqueue successfully but
-- prevented their owners from reading completion results.
CREATE OR REPLACE FUNCTION public.evo_get_workspace_command(p_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, private, public
AS $function$
DECLARE
  caller uuid := auth.uid();
  command_row jsonb;
BEGIN
  IF caller IS NULL THEN
    RAISE EXCEPTION 'Authentication required.' USING ERRCODE = '42501';
  END IF;
  SELECT jsonb_build_object(
    'id', id, 'command', command, 'status', status, 'result', result,
    'error', error, 'created_at', created_at, 'completed_at', completed_at
  ) INTO command_row
  FROM private.evo_control_commands
  WHERE id = p_id
    AND requested_by = caller
    AND EXISTS (
      SELECT 1 FROM public.memberships
      WHERE user_id = caller AND role = 'owner'
    )
    AND command = ANY(ARRAY[
      'workspace_status','workspace_read','workspace_apply','workspace_test',
      'code_generate','code_repair',
      'codespaces_status','codespaces_start','codespaces_stop','codespaces_restart',
      'engineering_task_create','engineering_task_get','engineering_task_transition',
      'engineering_task_attach','engineering_task_approve'
    ]::text[]);
  RETURN command_row;
END;
$function$;

REVOKE ALL ON FUNCTION public.evo_get_workspace_command(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.evo_get_workspace_command(uuid) TO authenticated;
