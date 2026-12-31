-- Integration tests for the owner-paired E.V.O. Cloud Shell task lane.
-- Synthetic identities only. Run after all repository migrations in isolated PostgreSQL.
BEGIN;

DO $schema_acl$
BEGIN
  IF NOT has_schema_privilege('authenticated', 'private', 'USAGE')
     OR has_schema_privilege('anon', 'private', 'USAGE') THEN
    RAISE EXCEPTION 'Authenticated tenant helpers need private schema usage; anonymous callers must not receive it.';
  END IF;
  IF has_table_privilege('anon', 'private.evo_cloud_shell_devices', 'SELECT')
     OR has_table_privilege('authenticated', 'private.evo_cloud_shell_devices', 'SELECT')
     OR has_table_privilege('anon', 'private.evo_cloud_shell_tasks', 'SELECT')
     OR has_table_privilege('authenticated', 'private.evo_cloud_shell_tasks', 'SELECT')
     OR has_table_privilege('anon', 'private.evo_cloud_shell_pairings', 'SELECT')
     OR has_table_privilege('authenticated', 'private.evo_cloud_shell_pairings', 'SELECT') THEN
    RAISE EXCEPTION 'Cloud Shell private tables are exposed to client roles.';
  END IF;
  IF has_function_privilege('anon', 'public.evo_cloud_shell_create_pairing(text)', 'EXECUTE')
     OR NOT has_function_privilege('authenticated', 'public.evo_cloud_shell_create_pairing(text)', 'EXECUTE')
     OR NOT has_function_privilege('anon', 'public.evo_cloud_shell_pair_device(text,text)', 'EXECUTE')
     OR NOT has_function_privilege('anon', 'public.evo_cloud_shell_claim_task(text)', 'EXECUTE')
     OR NOT has_function_privilege('anon', 'public.evo_cloud_shell_device_heartbeat(text,text,jsonb)', 'EXECUTE')
     OR NOT has_function_privilege('anon', 'public.evo_cloud_shell_renew_task_lease(text,uuid,uuid)', 'EXECUTE')
     OR NOT has_function_privilege('authenticated', 'public.evo_cloud_shell_enqueue_task(uuid,text)', 'EXECUTE')
     OR has_function_privilege('anon', 'public.evo_cloud_shell_enqueue_task(uuid,text)', 'EXECUTE') THEN
    RAISE EXCEPTION 'Cloud Shell RPC privileges are not correctly scoped.';
  END IF;
END;
$schema_acl$;

INSERT INTO auth.users (
  id, aud, role, email, encrypted_password, email_confirmed_at,
  raw_app_meta_data, raw_user_meta_data, created_at, updated_at
) VALUES
  ('41111111-1111-4111-8111-111111111111', 'authenticated', 'authenticated',
   'cloud-shell-owner-a@example.invalid', '', now(), '{}'::jsonb, '{}'::jsonb, now(), now()),
  ('42222222-2222-4222-8222-222222222222', 'authenticated', 'authenticated',
   'cloud-shell-owner-b@example.invalid', '', now(), '{}'::jsonb, '{}'::jsonb, now(), now()),
  ('43333333-3333-4333-8333-333333333333', 'authenticated', 'authenticated',
   'cloud-shell-non-owner@example.invalid', '', now(), '{}'::jsonb, '{}'::jsonb, now(), now())
ON CONFLICT (id) DO NOTHING;

INSERT INTO public.tenants(id, name, default_language)
VALUES
  ('41111111-aaaa-4111-8111-111111111111', 'Cloud Shell Owner A', 'en'),
  ('42222222-aaaa-4222-8222-222222222222', 'Cloud Shell Owner B', 'en')
ON CONFLICT (id) DO NOTHING;

INSERT INTO public.memberships(tenant_id, user_id, role)
VALUES
  ('41111111-aaaa-4111-8111-111111111111', '41111111-1111-4111-8111-111111111111', 'owner'),
  ('42222222-aaaa-4222-8222-222222222222', '42222222-2222-4222-8222-222222222222', 'owner')
ON CONFLICT (tenant_id, user_id) DO NOTHING;

DO $pair_hash$
DECLARE crypto_schema name; value_hash text;
BEGIN
  SELECT n.nspname INTO crypto_schema
  FROM pg_extension e JOIN pg_namespace n ON n.oid = e.extnamespace
  WHERE e.extname = 'pgcrypto';
  IF crypto_schema IS NULL THEN RAISE EXCEPTION 'pgcrypto is unavailable in the test database.'; END IF;
  EXECUTE format('select encode(%I.digest(convert_to($1, ''UTF8''), ''sha256''), ''hex'')', crypto_schema)
    INTO value_hash USING repeat('a', 48);
  PERFORM set_config('test.cloud_shell_pair_hash', value_hash, true);
END;
$pair_hash$;

SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claim.sub', '41111111-1111-4111-8111-111111111111', true);
SELECT public.evo_cloud_shell_create_pairing(current_setting('test.cloud_shell_pair_hash'));

RESET ROLE;
SET LOCAL ROLE anon;
SELECT set_config('request.jwt.claim.sub', '', true);
SELECT set_config('test.cloud_shell_pair_result',
  public.evo_cloud_shell_pair_device(repeat('a', 48), 'ci-cloud-shell')::text, true);

DO $pair_once$
DECLARE result jsonb; rejected boolean := false;
BEGIN
  result := current_setting('test.cloud_shell_pair_result')::jsonb;
  IF result->>'device_id' IS NULL OR result->>'device_token' !~ '^[a-f0-9]{64}$' THEN
    RAISE EXCEPTION 'Pairing did not return a valid device ID and one-time token.';
  END IF;
  BEGIN
    PERFORM public.evo_cloud_shell_pair_device(repeat('a', 48), 'second-use');
  EXCEPTION WHEN insufficient_privilege THEN rejected := true;
  END;
  IF NOT rejected THEN RAISE EXCEPTION 'A one-use pairing code was accepted twice.'; END IF;
END;
$pair_once$;

SELECT set_config('test.cloud_shell_device_id',
  (current_setting('test.cloud_shell_pair_result')::jsonb->>'device_id'), true);
SELECT set_config('test.cloud_shell_device_token',
  (current_setting('test.cloud_shell_pair_result')::jsonb->>'device_token'), true);
RESET ROLE;

SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claim.sub', '41111111-1111-4111-8111-111111111111', true);
SELECT set_config('test.cloud_shell_task_id',
  public.evo_cloud_shell_enqueue_task(current_setting('test.cloud_shell_device_id')::uuid, 'inspect')::text, true);

DO $owner_enqueue_checks$
DECLARE rejected boolean := false;
BEGIN
  BEGIN
    PERFORM public.evo_cloud_shell_enqueue_task(current_setting('test.cloud_shell_device_id')::uuid, 'bash');
  EXCEPTION WHEN invalid_parameter_value THEN rejected := true;
  END;
  IF NOT rejected THEN RAISE EXCEPTION 'An arbitrary Cloud Shell task ID was accepted.'; END IF;
END;
$owner_enqueue_checks$;
SELECT public.evo_cloud_shell_enqueue_task(current_setting('test.cloud_shell_device_id')::uuid, 'full_replica_transfer');
RESET ROLE;

SET LOCAL ROLE anon;
SELECT public.evo_cloud_shell_device_heartbeat(current_setting('test.cloud_shell_device_token'), 'online', '{"worker":"ci"}'::jsonb);
SELECT set_config('test.cloud_shell_claim',
  public.evo_cloud_shell_claim_task(current_setting('test.cloud_shell_device_token'))::text, true);

DO $lease_checks$
DECLARE claim jsonb; wrong_lease boolean; wrong_renewal boolean; renewed boolean;
BEGIN
  claim := current_setting('test.cloud_shell_claim')::jsonb;
  IF claim->>'task_id' <> 'inspect'
     OR claim->>'id' <> current_setting('test.cloud_shell_task_id') THEN
    RAISE EXCEPTION 'The paired Cloud Shell worker did not claim the owner-queued fixed task.';
  END IF;
  wrong_lease := public.evo_cloud_shell_complete_task(
    current_setting('test.cloud_shell_device_token'),
    (claim->>'id')::uuid,
    '33333333-3333-4333-8333-333333333333'::uuid,
    '{"status":"completed"}'::jsonb,
    null
  );
  IF wrong_lease THEN RAISE EXCEPTION 'A stale or incorrect lease token completed a task.'; END IF;

  wrong_renewal := public.evo_cloud_shell_renew_task_lease(
    current_setting('test.cloud_shell_device_token'),
    (claim->>'id')::uuid,
    '33333333-3333-4333-8333-333333333333'::uuid
  );
  IF wrong_renewal THEN RAISE EXCEPTION 'A stale or incorrect lease token renewed a task.'; END IF;

  renewed := public.evo_cloud_shell_renew_task_lease(
    current_setting('test.cloud_shell_device_token'),
    (claim->>'id')::uuid,
    (claim->>'lease_token')::uuid
  );
  IF NOT renewed THEN RAISE EXCEPTION 'The active lease could not be renewed.'; END IF;

  IF NOT public.evo_cloud_shell_complete_task(
    current_setting('test.cloud_shell_device_token'),
    (claim->>'id')::uuid,
    (claim->>'lease_token')::uuid,
    '{"task_id":"inspect","status":"completed","externalWrites":false}'::jsonb,
    null
  ) THEN RAISE EXCEPTION 'The renewed active lease could not complete its task.'; END IF;
END;
$lease_checks$;
RESET ROLE;

SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claim.sub', '41111111-1111-4111-8111-111111111111', true);
DO $owner_read$
DECLARE result jsonb; devices jsonb;
BEGIN
  result := public.evo_cloud_shell_get_task(current_setting('test.cloud_shell_task_id')::uuid);
  IF result->>'status' <> 'completed' OR result->'result'->>'task_id' <> 'inspect' THEN
    RAISE EXCEPTION 'Owner could not read the completed Cloud Shell task result.';
  END IF;
  devices := public.evo_cloud_shell_list_devices();
  IF jsonb_array_length(devices) <> 1 OR devices->0->>'device_id' <> current_setting('test.cloud_shell_device_id') THEN
    RAISE EXCEPTION 'Owner device list did not return exactly the paired device.';
  END IF;
END;
$owner_read$;

SELECT set_config('request.jwt.claim.sub', '42222222-2222-4222-8222-222222222222', true);
DO $cross_owner$
DECLARE result jsonb; devices jsonb; revoked boolean;
BEGIN
  result := public.evo_cloud_shell_get_task(current_setting('test.cloud_shell_task_id')::uuid);
  devices := public.evo_cloud_shell_list_devices();
  revoked := public.evo_cloud_shell_revoke_device(current_setting('test.cloud_shell_device_id')::uuid);
  IF result IS NOT NULL OR jsonb_array_length(devices) <> 0 OR revoked THEN
    RAISE EXCEPTION 'Cross-owner Cloud Shell access was not denied.';
  END IF;
END;
$cross_owner$;

SELECT set_config('request.jwt.claim.sub', '43333333-3333-4333-8333-333333333333', true);
DO $non_owner$
DECLARE rejected boolean := false;
BEGIN
  BEGIN
    PERFORM public.evo_cloud_shell_create_pairing(repeat('c', 64));
  EXCEPTION WHEN insufficient_privilege THEN rejected := true;
  END;
  IF NOT rejected THEN RAISE EXCEPTION 'A non-owner created a Cloud Shell pairing.'; END IF;
END;
$non_owner$;

SELECT set_config('request.jwt.claim.sub', '41111111-1111-4111-8111-111111111111', true);
DO $revoke$
DECLARE revoked boolean;
BEGIN
  revoked := public.evo_cloud_shell_revoke_device(current_setting('test.cloud_shell_device_id')::uuid);
  IF NOT revoked THEN RAISE EXCEPTION 'Owner could not revoke their paired device.'; END IF;
END;
$revoke$;
RESET ROLE;

SET LOCAL ROLE anon;
DO $revoked_device$
BEGIN
  IF public.evo_cloud_shell_device_heartbeat(current_setting('test.cloud_shell_device_token'), 'online', '{}'::jsonb) THEN
    RAISE EXCEPTION 'A revoked device token was accepted.';
  END IF;
  IF public.evo_cloud_shell_claim_task(current_setting('test.cloud_shell_device_token')) IS NOT NULL THEN
    RAISE EXCEPTION 'A revoked device claimed a task.';
  END IF;
  IF public.evo_cloud_shell_renew_task_lease(
    current_setting('test.cloud_shell_device_token'),
    current_setting('test.cloud_shell_task_id')::uuid,
    '22222222-2222-4222-8222-222222222222'::uuid
  ) THEN
    RAISE EXCEPTION 'A revoked device renewed a task lease.';
  END IF;
END;
$revoked_device$;
RESET ROLE;

ROLLBACK;
