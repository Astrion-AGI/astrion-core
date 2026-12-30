-- Durable, bounded receipt for each hosted/local E.V.O. worker process.
-- A stale running receipt is reported as abandoned by the read RPC; no work is replayed here.
CREATE TABLE IF NOT EXISTS private.evo_worker_cycle_receipts (
  instance_id uuid PRIMARY KEY REFERENCES private.evo_worker_instances(instance_id) ON DELETE RESTRICT,
  run_id text NOT NULL CHECK (length(run_id) BETWEEN 1 AND 128),
  worker_slot text NOT NULL CHECK (length(worker_slot) BETWEEN 1 AND 64),
  worker_kind text NOT NULL CHECK (worker_kind IN ('codespace','hosted_controller','local_agent')),
  status text NOT NULL CHECK (status IN ('running','completed','failed')),
  started_at timestamptz NOT NULL DEFAULT now(),
  last_seen_at timestamptz NOT NULL DEFAULT now(),
  lease_expires_at timestamptz NOT NULL,
  completed_at timestamptz,
  claimed_count integer NOT NULL DEFAULT 0 CHECK (claimed_count BETWEEN 0 AND 10000),
  completed_count integer NOT NULL DEFAULT 0 CHECK (completed_count BETWEEN 0 AND 10000),
  failed_count integer NOT NULL DEFAULT 0 CHECK (failed_count BETWEEN 0 AND 10000),
  last_command_id uuid,
  error_summary text CHECK (error_summary IS NULL OR length(error_summary) <= 500),
  metadata jsonb NOT NULL DEFAULT '{}'::jsonb
    CHECK (jsonb_typeof(metadata)='object' AND octet_length(metadata::text)<=1000),
  CHECK (completed_count + failed_count <= claimed_count),
  CHECK ((status='running' AND completed_at IS NULL) OR (status<>'running' AND completed_at IS NOT NULL))
);
CREATE INDEX IF NOT EXISTS evo_worker_cycle_receipts_recent_idx
  ON private.evo_worker_cycle_receipts (started_at DESC);
ALTER TABLE private.evo_worker_cycle_receipts ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON private.evo_worker_cycle_receipts FROM PUBLIC,anon,authenticated;
GRANT SELECT,INSERT,UPDATE ON private.evo_worker_cycle_receipts TO service_role;

CREATE OR REPLACE FUNCTION public.evo_record_worker_cycle_receipt(
  p_instance_id uuid,p_run_id text,p_worker_slot text,p_status text,
  p_claimed_count integer DEFAULT 0,p_completed_count integer DEFAULT 0,
  p_failed_count integer DEFAULT 0,p_last_command_id uuid DEFAULT NULL,
  p_error_summary text DEFAULT NULL,p_metadata jsonb DEFAULT '{}'::jsonb
)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path=pg_catalog,private
AS $function$
DECLARE
  worker private.evo_worker_instances%ROWTYPE;
  changed integer;
BEGIN
  IF coalesce(auth.role(),'') <> 'service_role' THEN
    RAISE EXCEPTION 'service role required' USING errcode='42501';
  END IF;
  IF p_instance_id IS NULL OR p_run_id IS NULL OR length(p_run_id) NOT BETWEEN 1 AND 128
     OR p_worker_slot IS NULL OR length(p_worker_slot) NOT BETWEEN 1 AND 64
     OR p_status NOT IN ('running','completed','failed')
     OR p_claimed_count NOT BETWEEN 0 AND 10000
     OR p_completed_count NOT BETWEEN 0 AND 10000
     OR p_failed_count NOT BETWEEN 0 AND 10000
     OR p_completed_count+p_failed_count>p_claimed_count
     OR (p_error_summary IS NOT NULL AND length(p_error_summary)>500)
     OR p_metadata IS NULL OR jsonb_typeof(p_metadata)<>'object'
     OR octet_length(p_metadata::text)>1000 THEN
    RAISE EXCEPTION 'invalid worker cycle receipt';
  END IF;
  SELECT * INTO worker FROM private.evo_worker_instances
  WHERE instance_id=p_instance_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'worker instance is not registered'; END IF;

  INSERT INTO private.evo_worker_cycle_receipts(
    instance_id,run_id,worker_slot,worker_kind,status,started_at,last_seen_at,
    lease_expires_at,completed_at,claimed_count,completed_count,failed_count,
    last_command_id,error_summary,metadata
  ) VALUES (
    p_instance_id,p_run_id,p_worker_slot,worker.worker_kind,p_status,now(),now(),
    CASE WHEN p_status='running' THEN now()+interval '10 minutes' ELSE now() END,
    CASE WHEN p_status='running' THEN NULL ELSE now() END,
    p_claimed_count,p_completed_count,p_failed_count,p_last_command_id,
    left(p_error_summary,500),p_metadata
  )
  ON CONFLICT(instance_id) DO UPDATE SET
    status=EXCLUDED.status,
    last_seen_at=now(),
    lease_expires_at=CASE WHEN EXCLUDED.status='running' THEN now()+interval '10 minutes' ELSE now() END,
    completed_at=EXCLUDED.completed_at,
    claimed_count=EXCLUDED.claimed_count,
    completed_count=EXCLUDED.completed_count,
    failed_count=EXCLUDED.failed_count,
    last_command_id=coalesce(EXCLUDED.last_command_id,private.evo_worker_cycle_receipts.last_command_id),
    error_summary=EXCLUDED.error_summary,
    metadata=EXCLUDED.metadata
  WHERE private.evo_worker_cycle_receipts.run_id=EXCLUDED.run_id
    AND private.evo_worker_cycle_receipts.worker_slot=EXCLUDED.worker_slot
    AND private.evo_worker_cycle_receipts.worker_kind=EXCLUDED.worker_kind
    AND private.evo_worker_cycle_receipts.status='running';
  GET DIAGNOSTICS changed=ROW_COUNT;

  -- Bound database growth for the five-minute hosted schedule. Preserve active
  -- runs; retain at most 1,000 terminal receipts and no terminal receipt older
  -- than 30 days. Remove old registry identities only after their receipts and
  -- any active command lease are gone.
  DELETE FROM private.evo_worker_cycle_receipts
  WHERE started_at < now()-interval '30 days'
     OR (
       status <> 'running'
       AND instance_id IN (
         SELECT instance_id
         FROM private.evo_worker_cycle_receipts
         WHERE status <> 'running'
         ORDER BY started_at DESC
         OFFSET 1000
       )
     );

  DELETE FROM private.evo_worker_instances w
  WHERE w.last_seen_at < now()-interval '30 days'
    AND NOT EXISTS (
      SELECT 1 FROM private.evo_worker_cycle_receipts r
      WHERE r.instance_id=w.instance_id
    )
    AND NOT EXISTS (
      SELECT 1 FROM private.evo_control_commands c
      WHERE c.claimed_by_instance_id=w.instance_id AND c.status='running'
    );

  RETURN changed=1;
END;
$function$;

CREATE OR REPLACE FUNCTION public.evo_list_worker_cycle_receipts(p_limit integer DEFAULT 20)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path=pg_catalog,private
AS $function$
DECLARE result jsonb;
BEGIN
  IF coalesce(auth.role(),'') <> 'service_role' THEN
    RAISE EXCEPTION 'service role required' USING errcode='42501';
  END IF;
  IF p_limit IS NULL OR p_limit NOT BETWEEN 1 AND 100 THEN
    RAISE EXCEPTION 'receipt limit must be between 1 and 100';
  END IF;
  SELECT coalesce(jsonb_agg(jsonb_build_object(
    'instanceId',instance_id,'runId',run_id,'workerSlot',worker_slot,
    'workerKind',worker_kind,
    'status',CASE WHEN status='running' AND lease_expires_at<=now() THEN 'abandoned' ELSE status END,
    'startedAt',started_at,'lastSeenAt',last_seen_at,'leaseExpiresAt',lease_expires_at,
    'completedAt',completed_at,'claimedCount',claimed_count,
    'completedCount',completed_count,'failedCount',failed_count,
    'lastCommandId',last_command_id,'errorSummary',error_summary,'metadata',metadata
  ) ORDER BY started_at DESC),'[]'::jsonb)
  INTO result
  FROM (
    SELECT * FROM private.evo_worker_cycle_receipts ORDER BY started_at DESC LIMIT p_limit
  ) recent;
  RETURN result;
END;
$function$;
REVOKE ALL ON FUNCTION public.evo_record_worker_cycle_receipt(uuid,text,text,text,integer,integer,integer,uuid,text,jsonb) FROM PUBLIC,anon,authenticated;
REVOKE ALL ON FUNCTION public.evo_list_worker_cycle_receipts(integer) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.evo_record_worker_cycle_receipt(uuid,text,text,text,integer,integer,integer,uuid,text,jsonb) TO service_role;
GRANT EXECUTE ON FUNCTION public.evo_list_worker_cycle_receipts(integer) TO service_role;
COMMENT ON TABLE private.evo_worker_cycle_receipts IS
  'Bounded durable summaries of E.V.O. worker process runs; command payloads and credentials are never stored.';
