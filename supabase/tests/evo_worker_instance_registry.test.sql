-- Per-instance registry integration tests. Run after all migrations on isolated PostgreSQL.
BEGIN;
DO $owner_seed$
BEGIN
  IF EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema='public' AND table_name='memberships' AND column_name='tenant_id'
  ) THEN
    INSERT INTO auth.users (
      id,aud,role,email,encrypted_password,email_confirmed_at,
      raw_app_meta_data,raw_user_meta_data,created_at,updated_at
    ) VALUES (
      '11111111-1111-4111-8111-111111111111','authenticated','authenticated',
      'worker-registry-owner@example.invalid','',now(),'{}'::jsonb,'{}'::jsonb,now(),now()
    ) ON CONFLICT (id) DO NOTHING;
    INSERT INTO public.tenants(id,name,default_language)
    VALUES ('33333333-3333-4333-8333-333333333333','ASTRION Worker Registry','en')
    ON CONFLICT (id) DO NOTHING;
    INSERT INTO public.memberships(tenant_id,user_id,role)
    VALUES ('33333333-3333-4333-8333-333333333333','11111111-1111-4111-8111-111111111111','owner')
    ON CONFLICT DO NOTHING;
  ELSE
    INSERT INTO public.memberships(user_id,role)
    VALUES ('11111111-1111-4111-8111-111111111111','owner')
    ON CONFLICT DO NOTHING;
  END IF;
END;
$owner_seed$;
SELECT set_config('request.jwt.claim.role', 'service_role', true);

DO $$
DECLARE
  a uuid := 'a1111111-1111-4111-8111-111111111111';
  b uuid := 'b2222222-2222-4222-8222-222222222222';
  rows jsonb;
  count_hosted integer;
BEGIN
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

  BEGIN
    PERFORM public.evo_record_worker_instance_heartbeat(
      'c3333333-3333-4333-8333-333333333333', 'hosted_controller', 'github_actions',
      'online', '["admin.execute_anything"]'::jsonb, 0, 1, '{}'::jsonb
    );
    RAISE EXCEPTION 'Unknown worker capability was accepted.';
  EXCEPTION WHEN raise_exception THEN
    IF SQLERRM = 'Unknown worker capability was accepted.' THEN RAISE; END IF;
  END;

  BEGIN
    PERFORM public.evo_record_worker_instance_heartbeat(
      'd4444444-4444-4444-8444-444444444444', 'hosted_controller', 'github_actions',
      'online', '["github.read"]'::jsonb, 2, 1, '{}'::jsonb
    );
    RAISE EXCEPTION 'Worker load above concurrency was accepted.';
  EXCEPTION WHEN raise_exception THEN
    IF SQLERRM = 'Worker load above concurrency was accepted.' THEN RAISE; END IF;
  END;

  IF NOT public.evo_record_worker_instance_heartbeat(
    'c5555555-5555-4555-8555-555555555555', 'local_agent', 'local_supervised', 'online',
    '["browser.navigate","web.research"]'::jsonb, 0, 1, '{"host":"local"}'::jsonb
  ) THEN
    RAISE EXCEPTION 'Local supervised worker did not register.';
  END IF;

  rows := public.evo_list_worker_instances();
  SELECT count(*) INTO count_hosted
  FROM jsonb_array_elements(rows) AS elements(item)
  WHERE item->>'workerKind' = 'hosted_controller'
    AND item->>'status' = 'online';

  IF count_hosted < 2 THEN
    RAISE EXCEPTION 'Two same-kind worker instances were not independently visible.';
  END IF;

  -- Capability-aware routing: the video worker cannot claim a browser command.
  INSERT INTO private.evo_control_commands (command, payload, requested_by)
  VALUES ('navigate', '{"url":"https://example.com"}'::jsonb, '11111111-1111-4111-8111-111111111111');

  IF public.evo_claim_controller_command(b) IS NOT NULL THEN
    RAISE EXCEPTION 'Worker without browser.navigate claimed the command.';
  END IF;

  DECLARE
    claimed_command jsonb;
    command_id uuid;
  BEGIN
    claimed_command := public.evo_claim_controller_command(a);
    IF claimed_command IS NULL THEN
      RAISE EXCEPTION 'Eligible browser worker did not claim the command.';
    END IF;
    command_id := (claimed_command->>'id')::uuid;

    IF public.evo_complete_controller_command(
      command_id, b, '{"wrongWorker":true}'::jsonb, NULL, false
    ) THEN
      RAISE EXCEPTION 'Non-owner worker completed another worker lease.';
    END IF;

    IF NOT public.evo_complete_controller_command(
      command_id, a, '{"ok":true}'::jsonb, NULL, false
    ) THEN
      RAISE EXCEPTION 'Owning worker could not complete its command.';
    END IF;
  END;

  INSERT INTO private.evo_control_commands (command, payload, requested_by)
  VALUES ('video_research', '{"query":"sample"}'::jsonb, '11111111-1111-4111-8111-111111111111');

  IF public.evo_claim_controller_command(
    'c5555555-5555-4555-8555-555555555555'
  ) IS NOT NULL THEN
    RAISE EXCEPTION 'Local worker without video.research claimed a video command.';
  END IF;

  DECLARE
    video_command jsonb;
  BEGIN
    video_command := public.evo_claim_controller_command(b);
    IF video_command IS NULL OR video_command->>'command' <> 'video_research' THEN
      RAISE EXCEPTION 'Video-capable hosted worker did not claim video research.';
    END IF;
    IF NOT public.evo_complete_controller_command(
      (video_command->>'id')::uuid, b, '{"ok":true}'::jsonb, NULL, false
    ) THEN
      RAISE EXCEPTION 'Video worker could not complete its own command.';
    END IF;
  END;

  IF NOT public.evo_record_worker_instance_heartbeat(
    a, 'hosted_controller', 'github_actions', 'offline',
    '["browser.navigate","github.read"]'::jsonb, 0, 2,
    '{"run":"synthetic-a"}'::jsonb
  ) THEN
    RAISE EXCEPTION 'First worker instance could not report offline.';
  END IF;

  rows := public.evo_list_worker_instances();
  SELECT count(*) INTO count_hosted
  FROM jsonb_array_elements(rows) AS elements(item)
  WHERE item->>'workerKind' = 'hosted_controller'
    AND item->>'status' = 'online';

  IF NOT EXISTS (
    SELECT 1
    FROM jsonb_array_elements(rows) AS elements(item)
    WHERE item->>'instanceId' = b::text
      AND item->>'workerKind' = 'hosted_controller'
      AND item->>'status' = 'online'
  ) OR EXISTS (
    SELECT 1
    FROM jsonb_array_elements(rows) AS elements(item)
    WHERE item->>'instanceId' = a::text
      AND item->>'status' <> 'offline'
  ) THEN
    RAISE EXCEPTION 'Stopping instance A changed peer B or failed to mark A offline (rows %).', rows;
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
