\set ON_ERROR_STOP on
DO $roles$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname='anon') THEN CREATE ROLE anon NOLOGIN; END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname='authenticated') THEN CREATE ROLE authenticated NOLOGIN; END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname='service_role') THEN CREATE ROLE service_role NOLOGIN BYPASSRLS; END IF;
END
$roles$;

CREATE SCHEMA IF NOT EXISTS private;
CREATE SCHEMA IF NOT EXISTS auth;
CREATE OR REPLACE FUNCTION auth.role() RETURNS text
LANGUAGE sql STABLE AS $$ SELECT nullif(current_setting('request.jwt.claim.role', true), '') $$;
CREATE OR REPLACE FUNCTION auth.uid() RETURNS uuid
LANGUAGE sql STABLE AS $$ SELECT nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;

CREATE TABLE public.memberships(user_id uuid NOT NULL, role text NOT NULL);
CREATE TABLE private.evo_control_commands (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  command text NOT NULL,
  payload jsonb NOT NULL DEFAULT '{}'::jsonb,
  requested_by uuid NOT NULL,
  status text NOT NULL DEFAULT 'queued',
  completed_at timestamptz,
  lease_expires_at timestamptz,
  error text,
  claimed_at timestamptz,
  attempt_count integer NOT NULL DEFAULT 0,
  max_attempts integer NOT NULL DEFAULT 3,
  available_at timestamptz NOT NULL DEFAULT now(),
  created_at timestamptz NOT NULL DEFAULT now(),
  dead_lettered_at timestamptz
);
CREATE TABLE private.evo_control_command_events (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  command_id uuid NOT NULL,
  event_type text NOT NULL,
  attempt integer NOT NULL,
  details jsonb NOT NULL DEFAULT '{}'::jsonb
);

CREATE TEMP TABLE dmp_test_state(command_id uuid);
GRANT SELECT, INSERT ON dmp_test_state TO authenticated, service_role;

-- The live ledger contains two byte-identical Racing-dispatch versions.
-- Replaying the exact historical body twice must be safe in a clean restore.
\i supabase/migrations/20261226195737_evo_hosted_racing_dispatch.sql
\i supabase/migrations/20261227130913_evo_hosted_racing_dispatch.sql

\i supabase/migrations/20261228140000_dmp_dual_mission_sprints.sql
\i supabase/migrations/20261228150000_dmp_hosted_command_lane.sql

DO $privileges$
BEGIN
  IF has_table_privilege('service_role','private.evo_dmp_sprints','SELECT')
     OR has_table_privilege('authenticated','private.evo_dmp_sprints','SELECT') THEN
    RAISE EXCEPTION 'direct DMP table access unexpectedly granted';
  END IF;
  IF NOT has_function_privilege('service_role','public.evo_create_dmp_sprint(jsonb)','EXECUTE')
     OR has_function_privilege('authenticated','public.evo_create_dmp_sprint(jsonb)','EXECUTE') THEN
    RAISE EXCEPTION 'DMP RPC execute grants are incorrect';
  END IF;
END
$privileges$;

-- Exercise the positive persistence path as the actual service_role database role.
SET ROLE service_role;
DO $service_role$
DECLARE
  v_owner uuid := '11111111-1111-4111-8111-111111111111';
  v_sprint jsonb;
  v_updated jsonb;
  v_audit jsonb;
  v_active jsonb;
BEGIN
  PERFORM set_config('request.jwt.claim.role','service_role',true);
  v_sprint := jsonb_build_object(
    'sprintId','integration-sprint-0001','ownerId',v_owner::text,'revision',0,
    'missionIds',jsonb_build_object('founder','mission-a','agentImprovement','mission-b'),
    'tasks',jsonb_build_array(jsonb_build_object('taskId','a','status','queued')),
    'events',jsonb_build_array(jsonb_build_object('type','created'))
  );
  PERFORM public.evo_create_dmp_sprint(v_sprint);
  IF public.evo_get_dmp_sprint('integration-sprint-0001')->>'requested_by' <> v_owner::text THEN
    RAISE EXCEPTION 'DMP sprint owner did not persist';
  END IF;
  v_updated := v_sprint || jsonb_build_object(
    'revision',1,
    'tasks',jsonb_build_array(jsonb_build_object('taskId','a','status','running')),
    'events',jsonb_build_array(jsonb_build_object('type','created'),jsonb_build_object('type','started'))
  );
  PERFORM public.evo_update_dmp_sprint('integration-sprint-0001',0,v_updated);
  v_active := public.evo_list_active_dmp_sprints(10);
  IF jsonb_array_length(v_active) <> 1
     OR v_active->0->>'sprint_id' <> 'integration-sprint-0001' THEN
    RAISE EXCEPTION 'active DMP sprint listing did not return the running sprint';
  END IF;
  BEGIN
    PERFORM public.evo_list_active_dmp_sprints(51);
    RAISE EXCEPTION 'unbounded DMP sprint listing unexpectedly succeeded';
  EXCEPTION WHEN invalid_parameter_value THEN NULL;
  END;
  BEGIN
    PERFORM public.evo_update_dmp_sprint('integration-sprint-0001',0,v_updated);
    RAISE EXCEPTION 'stale DMP revision unexpectedly succeeded';
  EXCEPTION WHEN serialization_failure THEN NULL;
  END;
  BEGIN
    PERFORM public.evo_update_dmp_sprint(
      'integration-sprint-0001',1,
      v_updated || jsonb_build_object('ownerId','22222222-2222-4222-8222-222222222222')
    );
    RAISE EXCEPTION 'DMP sprint owner mutation unexpectedly succeeded';
  EXCEPTION WHEN invalid_parameter_value THEN NULL;
  END;
  BEGIN
    PERFORM public.evo_update_dmp_sprint(
      'integration-sprint-0001',1,
      v_updated || jsonb_build_object('missionIds',jsonb_build_object('founder','forged','agentImprovement','mission-b'))
    );
    RAISE EXCEPTION 'DMP mission identity mutation unexpectedly succeeded';
  EXCEPTION WHEN invalid_parameter_value THEN NULL;
  END;
  BEGIN
    PERFORM public.evo_update_dmp_sprint(
      'integration-sprint-0001',1,
      jsonb_set(v_updated,'{events,0}',jsonb_build_object('type','forged'))
    );
    RAISE EXCEPTION 'DMP append-only event history mutation unexpectedly succeeded';
  EXCEPTION WHEN invalid_parameter_value THEN NULL;
  END;
  v_audit := public.evo_append_dmp_guardian_audit(
    'integration-sprint-0001','GENESIS',
    jsonb_build_object('sprintId','integration-sprint-0001','previousHash','GENESIS'),
    repeat('a',64)
  );
  BEGIN
    PERFORM public.evo_append_dmp_guardian_audit(
      'integration-sprint-0001','GENESIS',
      jsonb_build_object('sprintId','integration-sprint-0001','previousHash','GENESIS'),
      repeat('c',64)
    );
    RAISE EXCEPTION 'stale GUARDIAN audit head unexpectedly succeeded';
  EXCEPTION WHEN serialization_failure THEN NULL;
  END;
  v_audit := public.evo_append_dmp_guardian_audit(
    'integration-sprint-0001',repeat('a',64),
    jsonb_build_object('sprintId','integration-sprint-0001','previousHash',repeat('a',64)),
    repeat('b',64)
  );
  IF jsonb_array_length(public.evo_get_dmp_guardian_audit_records('integration-sprint-0001')) <> 2 THEN
    RAISE EXCEPTION 'GUARDIAN audit chain append or stale-head rejection failed';
  END IF;
END
$service_role$;
RESET ROLE;

-- Verify append-only event persistence as the isolated fixture's database owner.
DO $event_ledger$
BEGIN
  IF (SELECT count(*) FROM private.evo_dmp_sprint_events WHERE sprint_id='integration-sprint-0001') <> 2 THEN
    RAISE EXCEPTION 'DMP event ledger did not retain exactly the two immutable events';
  END IF;
END
$event_ledger$;

-- Exercise owner-authenticated command enqueue under the actual authenticated role.
INSERT INTO public.memberships(user_id,role)
VALUES ('11111111-1111-4111-8111-111111111111','owner');
SET ROLE authenticated;
DO $authenticated$
DECLARE
  v_command uuid;
BEGIN
  PERFORM set_config('request.jwt.claim.role','authenticated',true);
  PERFORM set_config('request.jwt.claim.sub','11111111-1111-4111-8111-111111111111',true);
  v_command := public.evo_enqueue_workspace_command(
    'dmp_start',jsonb_build_object('sprintId','integration-sprint-0001')
  );
  IF NOT public.evo_authorize_hosted_worker_wake(v_command) THEN
    RAISE EXCEPTION 'owner-authorized hosted DMP wake was rejected';
  END IF;
  IF public.evo_authorize_hosted_worker_wake(gen_random_uuid()) THEN
    RAISE EXCEPTION 'unowned or unknown command wake was authorized';
  END IF;
  INSERT INTO pg_temp.dmp_test_state(command_id) VALUES (v_command);

  -- A different authenticated user without owner membership cannot wake or enqueue DMP work.
  PERFORM set_config('request.jwt.claim.sub','22222222-2222-4222-8222-222222222222',true);
  BEGIN
    PERFORM public.evo_authorize_hosted_worker_wake(v_command);
    RAISE EXCEPTION 'non-owner unexpectedly authorized a hosted DMP wake';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;
  BEGIN
    PERFORM public.evo_enqueue_workspace_command('dmp_status','{}'::jsonb);
    RAISE EXCEPTION 'non-owner unexpectedly enqueued a DMP command';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;
END
$authenticated$;
RESET ROLE;

-- The Codespace lane must not claim the owner command; the hosted lane must.
SET ROLE service_role;
DO $controller$
DECLARE
  v_claim jsonb;
  v_command uuid;
BEGIN
  PERFORM set_config('request.jwt.claim.role','service_role',true);
  SELECT command_id INTO v_command FROM pg_temp.dmp_test_state;
  v_claim := public.evo_claim_command();
  IF v_claim IS NOT NULL THEN
    RAISE EXCEPTION 'Codespace lane claimed a hosted DMP command';
  END IF;
  v_claim := public.evo_claim_controller_command();
  IF v_claim IS NULL OR (v_claim->>'id')::uuid <> v_command THEN
    RAISE EXCEPTION 'Hosted controller did not claim the owner DMP command';
  END IF;
END
$controller$;
RESET ROLE;

-- Direct execution of service-only DMP persistence RPCs must fail as authenticated.
SET ROLE authenticated;
DO $denial$
BEGIN
  PERFORM set_config('request.jwt.claim.role','authenticated',true);
  BEGIN
    PERFORM public.evo_create_dmp_sprint('{}'::jsonb);
    RAISE EXCEPTION 'authenticated role unexpectedly executed service-only DMP RPC';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;
END
$denial$;
RESET ROLE;

SELECT 'DMP migrations and real PostgreSQL role/routing integration checks passed' AS result;
