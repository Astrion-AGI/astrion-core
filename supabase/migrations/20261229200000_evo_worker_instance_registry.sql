-- Per-process E.V.O. worker registry.
-- Additive Phase 1: keep the legacy worker-kind heartbeat API intact while
-- allowing multiple simultaneous instances of the same worker kind.

CREATE TABLE IF NOT EXISTS private.evo_worker_instances (
  instance_id uuid PRIMARY KEY,
  worker_kind text NOT NULL
    CHECK (worker_kind IN ('codespace', 'hosted_controller', 'local_agent')),
  runtime_name text NOT NULL
    CHECK (runtime_name IN ('github_actions', 'codespaces', 'local_supervised')),
  status text NOT NULL
    CHECK (status IN ('online', 'degraded', 'offline')),
  capabilities jsonb NOT NULL DEFAULT '[]'::jsonb
    CHECK (
      jsonb_typeof(capabilities) = 'array'
      AND jsonb_array_length(capabilities) <= 32
      AND octet_length(capabilities::text) <= 2000
    ),
  current_load smallint NOT NULL DEFAULT 0
    CHECK (current_load >= 0 AND current_load <= 32),
  max_concurrency smallint NOT NULL DEFAULT 1
    CHECK (max_concurrency >= 1 AND max_concurrency <= 32),
  last_seen_at timestamptz NOT NULL DEFAULT now(),
  lease_expires_at timestamptz NOT NULL,
  metadata jsonb NOT NULL DEFAULT '{}'::jsonb
    CHECK (jsonb_typeof(metadata) = 'object' AND octet_length(metadata::text) <= 1500),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS evo_worker_instances_live_idx
  ON private.evo_worker_instances (worker_kind, lease_expires_at DESC);

ALTER TABLE private.evo_worker_instances ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON private.evo_worker_instances FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE ON private.evo_worker_instances TO service_role;

CREATE OR REPLACE FUNCTION public.evo_record_worker_instance_heartbeat(
  p_instance_id uuid,
  p_worker_kind text,
  p_runtime_name text,
  p_status text,
  p_capabilities jsonb DEFAULT '[]'::jsonb,
  p_current_load integer DEFAULT 0,
  p_max_concurrency integer DEFAULT 1,
  p_metadata jsonb DEFAULT '{}'::jsonb
)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, private
AS $function$
DECLARE
  changed integer;
  allowed_capabilities text[] := ARRAY[
    'browser.navigate','browser.inspect','web.research','video.research',
    'video.frames','video.transcript','github.read','engineering.dispatch',
    'workspace.read','workspace.test','workspace.propose'
  ]::text[];
BEGIN
  IF coalesce(auth.role(), '') <> 'service_role' THEN
    RAISE EXCEPTION 'service role required' USING errcode = '42501';
  END IF;

  IF p_instance_id IS NULL
     OR p_worker_kind IS NULL OR p_worker_kind NOT IN ('codespace', 'hosted_controller', 'local_agent')
     OR p_runtime_name IS NULL OR p_runtime_name NOT IN ('github_actions', 'codespaces', 'local_supervised')
     OR p_status IS NULL OR p_status NOT IN ('online', 'degraded', 'offline')
     OR p_capabilities IS NULL OR jsonb_typeof(p_capabilities) <> 'array'
     OR p_metadata IS NULL OR jsonb_typeof(p_metadata) <> 'object'
     OR p_current_load IS NULL OR p_current_load < 0 OR p_current_load > 32
     OR p_max_concurrency IS NULL OR p_max_concurrency < 1 OR p_max_concurrency > 32
     OR p_current_load > p_max_concurrency THEN
    RAISE EXCEPTION 'invalid E.V.O. worker instance heartbeat';
  END IF;

  IF jsonb_array_length(p_capabilities) > 32
     OR octet_length(p_capabilities::text) > 2000
     OR octet_length(p_metadata::text) > 1500 THEN
    RAISE EXCEPTION 'E.V.O. worker heartbeat payload exceeds limits';
  END IF;

  IF EXISTS (
    SELECT 1 FROM jsonb_array_elements(p_capabilities) AS elements(value)
    WHERE jsonb_typeof(value) <> 'string'
       OR length(value #>> '{}') = 0
       OR length(value #>> '{}') > 64
       OR (value #>> '{}') <> ALL(allowed_capabilities)
  ) THEN
    RAISE EXCEPTION 'invalid E.V.O. worker capabilities';
  END IF;

  INSERT INTO private.evo_worker_instances (
    instance_id, worker_kind, runtime_name, status, capabilities,
    current_load, max_concurrency, last_seen_at, lease_expires_at,
    metadata, created_at, updated_at
  )
  VALUES (
    p_instance_id, p_worker_kind, p_runtime_name, p_status, p_capabilities,
    p_current_load, p_max_concurrency, now(),
    CASE WHEN p_status = 'offline' THEN now() ELSE now() + interval '90 seconds' END,
    p_metadata, now(), now()
  )
  ON CONFLICT (instance_id) DO UPDATE
  SET status = EXCLUDED.status,
      capabilities = EXCLUDED.capabilities,
      current_load = EXCLUDED.current_load,
      max_concurrency = EXCLUDED.max_concurrency,
      last_seen_at = EXCLUDED.last_seen_at,
      lease_expires_at = EXCLUDED.lease_expires_at,
      metadata = EXCLUDED.metadata,
      updated_at = EXCLUDED.updated_at
  WHERE private.evo_worker_instances.worker_kind = EXCLUDED.worker_kind
    AND private.evo_worker_instances.runtime_name = EXCLUDED.runtime_name;

  GET DIAGNOSTICS changed = ROW_COUNT;
  RETURN changed = 1;
END;
$function$;

CREATE OR REPLACE FUNCTION public.evo_list_worker_instances()
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, private
AS $function$
DECLARE
  result jsonb;
BEGIN
  IF coalesce(auth.role(), '') <> 'service_role' THEN
    RAISE EXCEPTION 'service role required' USING errcode = '42501';
  END IF;

  SELECT coalesce(jsonb_agg(jsonb_build_object(
    'instanceId', instance_id,
    'workerKind', worker_kind,
    'runtimeName', runtime_name,
    'status', CASE WHEN status <> 'offline' AND lease_expires_at > now()
                   THEN status ELSE 'offline' END,
    'capabilities', capabilities,
    'currentLoad', current_load,
    'maxConcurrency', max_concurrency,
    'lastSeenAt', last_seen_at,
    'leaseExpiresAt', lease_expires_at,
    'metadata', metadata
  ) ORDER BY worker_kind, created_at), '[]'::jsonb)
  INTO result
  FROM private.evo_worker_instances;

  RETURN result;
END;
$function$;

REVOKE ALL ON FUNCTION public.evo_record_worker_instance_heartbeat(uuid,text,text,text,jsonb,integer,integer,jsonb) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.evo_list_worker_instances() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.evo_record_worker_instance_heartbeat(uuid,text,text,text,jsonb,integer,integer,jsonb) TO service_role;
GRANT EXECUTE ON FUNCTION public.evo_list_worker_instances() TO service_role;
