-- Per-instance registry integration tests. Run after all migrations on isolated PostgreSQL.
BEGIN;

DO $$
DECLARE
  a uuid := 'a1111111-1111-4111-8111-111111111111';
  b uuid := 'b2222222-2222-4222-8222-222222222222';
  rows jsonb;
  count_hosted integer;
BEGIN
  PERFORM set_config('request.jwt.claim.role', 'service_role', true);
  SET LOCAL ROLE service_role;

  IF NOT public.evo_record_worker_instance_heartbeat(
    a, 'hosted_controller', 'github_actions', 'online',
    '["browser.navigate","github.read"]'::jsonb, 0, 2,
    '{"run":"synthetic-a"}'::jsonb
  ) THEN
    RAISE EXCEPTION 'First hosted worker instance did not register.';
  END IF;

  IF NOT public.evo_record_worker_instance_heartbeat(
    b, 'hosted_controller', 'github_actions', 'online',
    '["video.research"]'::jsonb, 1, 2,
    '{"run":"synthetic-b"}'::jsonb
  ) THEN
    RAISE EXCEPTION 'Second hosted worker instance did not register.';
  END IF;

  rows := public.evo_list_worker_instances();
  SELECT count(*) INTO count_hosted
  FROM jsonb_array_elements(rows) AS elements(item)
  WHERE item->>'workerKind' = 'hosted_controller'
    AND item->>'status' = 'online';

  IF count_hosted < 2 THEN
    RAISE EXCEPTION 'Two same-kind worker instances were not independently visible.';
  END IF;

  IF NOT public.evo_record_worker_instance_heartbeat(
    a, 'hosted_controller', 'github_actions', 'offline',
    '["browser.navigate","github.read"]'::jsonb, 0, 2,
    '{"run":"synthetic-a"}'::jsonb
  ) THEN
    RAISE EXCEPTION 'First worker instance could not report offline.';
  END IF;

  rows := public.evo_list_worker_instances();
  SELECT count(*) INTO count_hosted
  FROM jsonb_array_elements(rows) item
  WHERE item->>'workerKind' = 'hosted_controller'
    AND item->>'status' = 'online';

  IF count_hosted <> 1 THEN
    RAISE EXCEPTION 'Stopping one instance incorrectly marked its peer offline.';
  END IF;

  IF public.evo_record_worker_instance_heartbeat(
    a, 'codespace', 'codespaces', 'online', '[]'::jsonb, 0, 1, '{}'::jsonb
  ) THEN
    RAISE EXCEPTION 'Worker instance identity was allowed to change worker kind.';
  END IF;

  IF has_table_privilege('anon', 'private.evo_worker_instances', 'SELECT')
     OR has_table_privilege('authenticated', 'private.evo_worker_instances', 'SELECT')
     OR has_function_privilege('anon',
       'public.evo_record_worker_instance_heartbeat(uuid,text,text,text,jsonb,integer,integer,jsonb)', 'EXECUTE')
     OR has_function_privilege('authenticated',
       'public.evo_list_worker_instances()', 'EXECUTE')
     OR NOT has_function_privilege('service_role',
       'public.evo_record_worker_instance_heartbeat(uuid,text,text,text,jsonb,integer,integer,jsonb)', 'EXECUTE') THEN
    RAISE EXCEPTION 'Worker registry ACL is not service-role-only.';
  END IF;
END;
$$;

ROLLBACK;
