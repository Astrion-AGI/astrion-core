-- Durable worker-cycle receipt ACL, identity, counters and abandoned-run tests.
BEGIN;
SELECT set_config('request.jwt.claim.role','service_role',true);
DO $$
DECLARE
  worker_id uuid := 'f1111111-1111-4111-8111-111111111111';
  listed jsonb;
  lease_expiry timestamptz;
BEGIN
  PERFORM public.evo_record_worker_instance_heartbeat(
    worker_id,'hosted_controller','github_actions','online',
    '["browser.navigate","github.read"]'::jsonb,0,1,'{"test":"cycle-receipt"}'::jsonb
  );
  IF NOT public.evo_record_worker_cycle_receipt(
    worker_id,'run-123','default','running',0,0,0,NULL,NULL,'{"workflow":"test"}'::jsonb
  ) THEN RAISE EXCEPTION 'initial worker cycle receipt was not created'; END IF;
  IF NOT public.evo_record_worker_cycle_receipt(
    worker_id,'run-123','default','running',2,1,0,
    'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',NULL,'{"workflow":"test"}'::jsonb
  ) THEN RAISE EXCEPTION 'worker cycle progress was not persisted'; END IF;
  SELECT lease_expires_at INTO lease_expiry
  FROM private.evo_worker_cycle_receipts WHERE instance_id=worker_id;
  IF lease_expiry <= now()+interval '9 minutes' THEN
    RAISE EXCEPTION 'worker-cycle heartbeat did not renew its lease';
  END IF;
  IF NOT public.evo_record_worker_cycle_receipt(
    worker_id,'run-123','default','completed',2,2,0,
    'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',NULL,'{"workflow":"test"}'::jsonb
  ) THEN RAISE EXCEPTION 'worker cycle terminal receipt was not persisted'; END IF;
  listed := public.evo_list_worker_cycle_receipts(10);
  IF NOT EXISTS (
    SELECT 1 FROM jsonb_array_elements(listed) AS elements(item)
    WHERE item->>'instanceId'=worker_id::text
      AND item->>'runId'='run-123'
      AND item->>'status'='completed'
      AND (item->>'claimedCount')::integer=2
      AND (item->>'completedCount')::integer=2
  ) THEN RAISE EXCEPTION 'completed worker receipt was not listed accurately: %',listed; END IF;

  IF public.evo_record_worker_cycle_receipt(
    worker_id,'different-run','default','running',0,0,0,NULL,NULL,'{}'::jsonb
  ) THEN RAISE EXCEPTION 'a new run overwrote an existing instance receipt'; END IF;

  PERFORM public.evo_record_worker_instance_heartbeat(
    'f2222222-2222-4222-8222-222222222222','hosted_controller','github_actions','online',
    '["github.read"]'::jsonb,0,1,'{}'::jsonb
  );
  PERFORM public.evo_record_worker_cycle_receipt(
    'f2222222-2222-4222-8222-222222222222','run-abandoned','default','running',1,0,0,
    'cccccccc-cccc-4ccc-8ccc-cccccccccccc',NULL,'{}'::jsonb
  );
  UPDATE private.evo_worker_cycle_receipts
  SET lease_expires_at=now()-interval '1 second'
  WHERE run_id='run-abandoned';
  listed := public.evo_list_worker_cycle_receipts(10);
  IF NOT EXISTS (
    SELECT 1 FROM jsonb_array_elements(listed) AS elements(item)
    WHERE item->>'runId'='run-abandoned' AND item->>'status'='abandoned'
  ) THEN RAISE EXCEPTION 'expired worker cycle was not reported abandoned'; END IF;

  -- Terminal receipts and stale worker identities are pruned to bound storage.
  UPDATE private.evo_worker_cycle_receipts
  SET started_at=now()-interval '31 days',last_seen_at=now()-interval '31 days',
      lease_expires_at=now()-interval '31 days'
  WHERE instance_id=worker_id;
  UPDATE private.evo_worker_instances
  SET last_seen_at=now()-interval '31 days',lease_expires_at=now()-interval '31 days'
  WHERE instance_id=worker_id;
  PERFORM public.evo_record_worker_cycle_receipt(
    'f2222222-2222-4222-8222-222222222222','run-abandoned','default','running',1,0,0,
    'cccccccc-cccc-4ccc-8ccc-cccccccccccc',NULL,'{}'::jsonb
  );
  IF EXISTS (SELECT 1 FROM private.evo_worker_cycle_receipts WHERE instance_id=worker_id)
     OR EXISTS (SELECT 1 FROM private.evo_worker_instances WHERE instance_id=worker_id) THEN
    RAISE EXCEPTION 'expired terminal receipt or stale worker registry row was not pruned';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM private.evo_worker_cycle_receipts
                 WHERE instance_id='f2222222-2222-4222-8222-222222222222'
                   AND status='running') THEN
    RAISE EXCEPTION 'active worker receipt was pruned';
  END IF;

  BEGIN
    PERFORM public.evo_record_worker_cycle_receipt(
      worker_id,'run-123','default','completed',1,2,0,NULL,NULL,'{}'::jsonb
    );
    RAISE EXCEPTION 'invalid receipt counters were accepted';
  EXCEPTION WHEN raise_exception THEN
    IF SQLERRM='invalid receipt counters were accepted' THEN RAISE; END IF;
  END;

  IF has_table_privilege('anon','private.evo_worker_cycle_receipts','SELECT')
     OR has_table_privilege('authenticated','private.evo_worker_cycle_receipts','SELECT')
     OR has_function_privilege('anon','public.evo_list_worker_cycle_receipts(integer)','EXECUTE')
     OR has_function_privilege('authenticated','public.evo_record_worker_cycle_receipt(uuid,text,text,text,integer,integer,integer,uuid,text,jsonb)','EXECUTE')
     OR NOT has_function_privilege('service_role','public.evo_list_worker_cycle_receipts(integer)','EXECUTE') THEN
    RAISE EXCEPTION 'worker cycle receipt ACL is not service-role-only';
  END IF;
END $$;
ROLLBACK;
