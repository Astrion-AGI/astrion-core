\set ON_ERROR_STOP on
DO $roles$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname='anon') THEN CREATE ROLE anon NOLOGIN; END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname='authenticated') THEN CREATE ROLE authenticated NOLOGIN; END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname='service_role') THEN CREATE ROLE service_role NOLOGIN BYPASSRLS; END IF;
END
$roles$;

CREATE SCHEMA IF NOT EXISTS private;
GRANT USAGE ON SCHEMA private TO service_role;
CREATE SCHEMA IF NOT EXISTS auth;
CREATE OR REPLACE FUNCTION auth.role() RETURNS text
LANGUAGE sql STABLE AS $$ SELECT nullif(current_setting('request.jwt.claim.role', true), '') $$;
CREATE OR REPLACE FUNCTION auth.uid() RETURNS uuid
LANGUAGE sql STABLE AS $$ SELECT nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
CREATE OR REPLACE FUNCTION auth.jwt() RETURNS jsonb
LANGUAGE sql STABLE AS $$ SELECT coalesce(nullif(current_setting('request.jwt.claims', true), '')::jsonb, '{}'::jsonb) $$;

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

-- Test-only SECURITY DEFINER observer preserves the production table privilege boundary.
CREATE OR REPLACE FUNCTION public.dmp_test_command_status(p_id uuid)
RETURNS text
LANGUAGE sql
SECURITY DEFINER
SET search_path = pg_catalog, private
AS $$
  SELECT status FROM private.evo_control_commands WHERE id = p_id
$$;
REVOKE ALL ON FUNCTION public.dmp_test_command_status(uuid) FROM PUBLIC, anon, authenticated;
CREATE OR REPLACE FUNCTION public.dmp_test_has_command(p_command text)
RETURNS boolean
LANGUAGE sql
SECURITY DEFINER
SET search_path = pg_catalog, private
AS $$
  SELECT EXISTS (SELECT 1 FROM private.evo_control_commands WHERE command = p_command)
$$;
REVOKE ALL ON FUNCTION public.dmp_test_has_command(text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.dmp_test_has_command(text) TO service_role;
CREATE OR REPLACE FUNCTION public.dmp_test_complete_command(p_id uuid)
RETURNS void
LANGUAGE sql
SECURITY DEFINER
SET search_path = pg_catalog, private
AS $$
  UPDATE private.evo_control_commands
     SET status='completed', completed_at=now(), lease_expires_at=NULL
   WHERE id=p_id
$$;
REVOKE ALL ON FUNCTION public.dmp_test_complete_command(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.dmp_test_complete_command(uuid) TO service_role;

CREATE OR REPLACE FUNCTION public.dmp_test_expire_command(p_id uuid)
RETURNS void
LANGUAGE sql
SECURITY DEFINER
SET search_path = pg_catalog, private
AS $$
  UPDATE private.evo_control_commands
     SET status='running', claimed_at=now()-interval '3 minutes',
         lease_expires_at=now()-interval '1 minute', attempt_count=1
   WHERE id=p_id
$$;
REVOKE ALL ON FUNCTION public.dmp_test_expire_command(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.dmp_test_expire_command(uuid) TO service_role;


GRANT EXECUTE ON FUNCTION public.dmp_test_command_status(uuid) TO service_role;

CREATE TEMP TABLE dmp_test_state(command_id uuid, browser_health_id uuid, engineering_read_id uuid, research_id uuid, retry_command_id uuid);
GRANT SELECT, INSERT ON dmp_test_state TO authenticated, service_role;

\i supabase/migrations/20261223224328_evo_engineering_task_store.sql
\i supabase/migrations/20261225150310_evo_engineering_task_leases.sql
\i supabase/migrations/20261230180000_evo_engineering_task_lease_fencing.sql

-- The live ledger records two byte-identical Racing-dispatch applications.
-- Replay both exact versioned files in a clean restore to verify idempotency.
\i supabase/migrations/20261226195737_evo_hosted_racing_dispatch.sql
\i supabase/migrations/20261227130913_evo_hosted_racing_dispatch.sql

\i supabase/migrations/20261228140000_dmp_dual_mission_sprints.sql
\i supabase/migrations/20261228150000_dmp_hosted_command_lane.sql
\i supabase/migrations/20261230110000_restore_research_and_dmp_command_allowlist.sql
\i supabase/migrations/20261229100000_restore_authenticated_private_schema_usage.sql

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
  v_browser_health uuid;
  v_engineering_read uuid;
  v_research uuid;
  v_retry_command uuid;
BEGIN
  PERFORM set_config('request.jwt.claim.role','authenticated',true);
  PERFORM set_config('request.jwt.claim.sub','11111111-1111-4111-8111-111111111111',true);
  v_command := public.evo_enqueue_workspace_command(
    'dmp_start',jsonb_build_object('sprintId','integration-sprint-0001')
  );
  v_browser_health := public.evo_enqueue_workspace_command('browser_health','{}'::jsonb);
  v_engineering_read := public.evo_enqueue_workspace_command(
    'engineering_task_read',jsonb_build_object('taskId','integration-task-0001')
  );
  v_research := public.evo_enqueue_workspace_command(
    'research',jsonb_build_object('query','bounded public research integration test')
  );
  v_retry_command := public.evo_enqueue_workspace_command('dmp_resume','{}'::jsonb);
  IF NOT public.evo_authorize_hosted_worker_wake(v_command)
     OR NOT public.evo_authorize_hosted_worker_wake(v_engineering_read)
     OR NOT public.evo_authorize_hosted_worker_wake(v_research) THEN
    RAISE EXCEPTION 'owner-authorized hosted DMP/engineering/research wake was rejected';
  END IF;
  IF public.evo_authorize_hosted_worker_wake(v_browser_health) THEN
    RAISE EXCEPTION 'Codespace-only browser_health command was authorized for hosted wake';
  END IF;
  IF public.evo_authorize_hosted_worker_wake(gen_random_uuid()) THEN
    RAISE EXCEPTION 'unowned or unknown command wake was authorized';
  END IF;
  BEGIN
    PERFORM public.evo_enqueue_workspace_command('browser_health',jsonb_build_object('unexpected',true));
    RAISE EXCEPTION 'browser_health accepted a caller payload';
  EXCEPTION WHEN invalid_parameter_value THEN NULL;
  END;
  BEGIN
    PERFORM public.evo_enqueue_workspace_command('workspace_apply','{}'::jsonb);
    RAISE EXCEPTION 'retired workspace_apply command was accepted';
  EXCEPTION WHEN invalid_parameter_value THEN NULL;
  END;
  BEGIN
    PERFORM public.evo_enqueue_workspace_command('workspace_test','{}'::jsonb);
    RAISE EXCEPTION 'retired workspace_test command was accepted';
  EXCEPTION WHEN invalid_parameter_value THEN NULL;
  END;
  INSERT INTO pg_temp.dmp_test_state(command_id,browser_health_id,engineering_read_id,research_id,retry_command_id)
  VALUES (v_command,v_browser_health,v_engineering_read,v_research,v_retry_command);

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
  v_browser_health uuid;
  v_engineering_read uuid;
  v_research uuid;
  v_retry_command uuid;
  v_status text;
BEGIN
  PERFORM set_config('request.jwt.claim.role','service_role',true);
  IF public.dmp_test_has_command('codespaces_start') THEN
    RAISE EXCEPTION 'ordinary/DMP enqueue implicitly inserted a Codespace start';
  END IF;
  SELECT command_id,browser_health_id,engineering_read_id,research_id,retry_command_id
    INTO v_command,v_browser_health,v_engineering_read,v_research,v_retry_command
    FROM pg_temp.dmp_test_state;

  v_claim := public.evo_claim_command();
  IF v_claim IS NULL OR (v_claim->>'id')::uuid <> v_browser_health THEN
    RAISE EXCEPTION 'Codespace lane did not exclusively claim browser_health';
  END IF;
  PERFORM public.dmp_test_complete_command(v_browser_health);

  v_claim := public.evo_claim_controller_command();
  IF v_claim IS NULL OR (v_claim->>'id')::uuid <> v_command THEN
    RAISE EXCEPTION 'Hosted controller did not claim the owner DMP command';
  END IF;
  PERFORM public.dmp_test_complete_command(v_command);

  v_claim := public.evo_claim_controller_command();
  IF v_claim IS NULL OR (v_claim->>'id')::uuid <> v_engineering_read THEN
    RAISE EXCEPTION 'Hosted controller did not claim engineering_task_read';
  END IF;
  PERFORM public.dmp_test_complete_command(v_engineering_read);

  v_claim := public.evo_claim_controller_command();
  IF v_claim IS NULL OR (v_claim->>'id')::uuid <> v_research THEN
    RAISE EXCEPTION 'Hosted controller did not claim the owner research command';
  END IF;
  PERFORM public.dmp_test_complete_command(v_research);

  v_claim := public.evo_claim_controller_command();
  IF v_claim IS NULL OR (v_claim->>'id')::uuid <> v_retry_command THEN
    RAISE EXCEPTION 'Hosted controller did not claim the second DMP command';
  END IF;
  PERFORM public.dmp_test_expire_command(v_retry_command);
  v_claim := public.evo_claim_controller_command();
  IF v_claim IS NOT NULL THEN
    RAISE EXCEPTION 'expired DMP command was automatically replayed';
  END IF;
  SELECT public.dmp_test_command_status(v_retry_command) INTO v_status;
  IF v_status <> 'failed' THEN
    RAISE EXCEPTION 'expired DMP command did not fail closed (status=%)',v_status;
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


-- Exercise ASTRION CONTINUUM's append-only start/terminal event ledger.
SET ROLE service_role;
DO $continuum$
DECLARE
  v_open jsonb;
BEGIN
  PERFORM set_config('request.jwt.claim.role','service_role',true);
  PERFORM set_config('request.jwt.claims','{"role":"service_role"}',true);
  IF NOT public.evo_engineering_runtime_ready() THEN
    RAISE EXCEPTION 'fenced engineering and CONTINUUM schema preflight did not pass';
  END IF;
  IF (public.evo_get_engineering_task_lease_history('integration-task-0001')->>'complete')::boolean IS DISTINCT FROM true THEN
    RAISE EXCEPTION 'complete engineering lease history RPC failed';
  END IF;
  IF NOT public.evo_record_continuum_event(
    'continuum-test-run-0001','hosted_controller','started',
    jsonb_build_object('startCriteria','integration test start','enduranceChallenge',false)
  ) THEN RAISE EXCEPTION 'CONTINUUM start event was not persisted'; END IF;
  -- Duplicate start is idempotent and cannot create a second start record.
  PERFORM public.evo_record_continuum_event(
    'continuum-test-run-0001','hosted_controller','started','{}'::jsonb
  );
  v_open := public.evo_list_open_continuum_sessions(now()+interval '1 second',10);
  IF jsonb_array_length(v_open) <> 1 OR v_open->0->>'runId' <> 'continuum-test-run-0001' THEN
    RAISE EXCEPTION 'CONTINUUM open-session query did not return the incomplete run';
  END IF;
  PERFORM public.evo_record_continuum_event(
    'continuum-test-run-0001','hosted_controller','completed',
    jsonb_build_object('durationMs',1000,'outcome','bounded_invocation_finished')
  );
  -- Duplicate terminal event is idempotent.
  PERFORM public.evo_record_continuum_event(
    'continuum-test-run-0001','hosted_controller','completed',
    jsonb_build_object('durationMs',1000,'outcome','bounded_invocation_finished')
  );
  v_open := public.evo_list_open_continuum_sessions(now()+interval '1 second',10);
  IF jsonb_array_length(v_open) <> 0 THEN
    RAISE EXCEPTION 'Completed CONTINUUM run remained open';
  END IF;
  PERFORM public.evo_record_continuum_event(
    'continuum-test-run-0002','hosted_controller','started','{}'::jsonb
  );
  PERFORM public.evo_record_continuum_event(
    'continuum-test-run-0002','hosted_controller','interrupted',
    jsonb_build_object('exactInterruptionTimeKnown',false)
  );
  BEGIN
    PERFORM public.evo_record_continuum_event(
      'continuum-test-run-0001','hosted_controller','interrupted','{}'::jsonb
    );
    RAISE EXCEPTION 'CONTINUUM allowed conflicting terminal events';
  EXCEPTION WHEN check_violation THEN NULL;
  END;
  BEGIN
    PERFORM public.evo_record_continuum_event(
      'continuum-test-run-0003','hosted_controller','completed','{}'::jsonb
    );
    RAISE EXCEPTION 'CONTINUUM allowed a terminal event without a start';
  EXCEPTION WHEN check_violation THEN NULL;
  END;
  IF (SELECT count(*) FROM private.evo_continuum_session_events
      WHERE run_id='continuum-test-run-0001') <> 2 THEN
    RAISE EXCEPTION 'CONTINUUM ledger is not append-only/idempotent for completed runs';
  END IF;

  -- Versioned performance records preserve limitations, resource telemetry,
  -- evidence provenance, and independent review without upgrading claims.
  PERFORM public.evo_append_continuum_performance_record(jsonb_build_object(
    'recordId','continuum-baseline-test','version',1,'metric','active_execution_duration',
    'durationMs',1680000,'measurementMethod','CI integration fixture; deterministic synthetic measurement',
    'startCriteria','fixture start','endCriteria','fixture stop',
    'environment',jsonb_build_object('runtime','postgres-ci'),
    'resourceConsumption',jsonb_build_object('billingUsageKnown',false),
    'evidence',jsonb_build_object('packageSha256',repeat('a',64)),
    'limitations',jsonb_build_array('synthetic test fixture; not a real CONTINUUM achievement'),
    'verificationStatus','demonstrated','safe',true,'affordable',false,
    'independentReview',jsonb_build_object('status','not_reviewed')
  ));
  PERFORM public.evo_append_continuum_performance_record(jsonb_build_object(
    'recordId','continuum-baseline-test','version',2,'metric','active_execution_duration',
    'durationMs',1680000,'measurementMethod','CI integration fixture; independent evidence-review path test',
    'startCriteria','fixture start','endCriteria','fixture stop',
    'environment',jsonb_build_object('runtime','postgres-ci'),
    'resourceConsumption',jsonb_build_object('billingUsageKnown',false),
    'evidence',jsonb_build_object('packageSha256',repeat('b',64)),
    'limitations',jsonb_build_array('synthetic test fixture; not a real CONTINUUM achievement'),
    'verificationStatus','verified','safe',true,'affordable',true,
    'independentReview',jsonb_build_object('status','passed','reviewId','integration-fixture','reviewer','independent-ci-reviewer','reviewedAt','2026-12-30T00:00:00Z','reviewMethod','fixture integrity assertions')
  ));
  v_open := public.evo_list_continuum_performance_records('continuum-baseline-test',10);
  IF jsonb_array_length(v_open) <> 2 OR v_open->0->>'verification_status' <> 'demonstrated' THEN
    -- The list is returned in ascending record timestamp/version order.
    RAISE EXCEPTION 'CONTINUUM versioned performance records were not retained';
  END IF;
  BEGIN
    PERFORM public.evo_append_continuum_performance_record(jsonb_build_object(
      'recordId','continuum-baseline-test','version',4,'metric','active_execution_duration',
      'durationMs',1680000,'measurementMethod','invalid version test',
      'startCriteria','start','endCriteria','end','environment','{}'::jsonb,
      'resourceConsumption','{}'::jsonb,'evidence',jsonb_build_object('packageSha256',repeat('c',64)),
      'limitations','[]'::jsonb,'verificationStatus','verified','safe',true,'affordable',true,
      'independentReview',jsonb_build_object('status','passed','reviewer','independent-ci-reviewer','reviewedAt','2026-12-30T00:00:00Z','reviewMethod','fixture integrity assertions')
    ));
    RAISE EXCEPTION 'CONTINUUM accepted a skipped record version';
  EXCEPTION WHEN serialization_failure THEN NULL;
  END;
  BEGIN
    PERFORM public.evo_append_continuum_performance_record(jsonb_build_object(
      'recordId','continuum-invalid-verified','version',1,'metric','active_execution_duration',
      'durationMs',1680000,'measurementMethod','invalid evidence test',
      'startCriteria','start','endCriteria','end','environment','{}'::jsonb,
      'resourceConsumption','{}'::jsonb,'evidence','{}'::jsonb,
      'limitations','[]'::jsonb,'verificationStatus','verified','safe',true,'affordable',true,
      'independentReview',jsonb_build_object('status','passed')
    ));
    RAISE EXCEPTION 'CONTINUUM accepted a verified record without an evidence hash';
  EXCEPTION WHEN invalid_parameter_value THEN NULL;
  END;
  BEGIN
    INSERT INTO private.evo_continuum_performance_records(
      record_id,version,metric,duration_ms,measurement_method,start_criteria,end_criteria,
      environment,resource_consumption,evidence,limitations,verification_status,safe,affordable,independent_review
    ) VALUES ('direct-ledger-write',1,'duration',1,'method','start','end','{}','{}','{}','[]','unverified',false,false,'{}');
    RAISE EXCEPTION 'service_role unexpectedly received direct CONTINUUM ledger insert access';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;
END
$continuum$;
RESET ROLE;

SET ROLE authenticated;
DO $continuum_denial$
BEGIN
  PERFORM set_config('request.jwt.claim.role','authenticated',true);
  PERFORM set_config('request.jwt.claims','{"role":"authenticated"}',true);
  BEGIN
    PERFORM public.evo_record_continuum_event(
      'continuum-auth-denial','hosted_controller','started','{}'::jsonb
    );
    RAISE EXCEPTION 'authenticated role unexpectedly wrote a CONTINUUM event';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;
  BEGIN
    PERFORM public.evo_list_open_continuum_sessions(now(),10);
    RAISE EXCEPTION 'authenticated role unexpectedly read CONTINUUM sessions';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;
  BEGIN
    PERFORM public.evo_list_continuum_performance_records(NULL,10);
    RAISE EXCEPTION 'authenticated role unexpectedly read CONTINUUM performance records';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;
  BEGIN
    PERFORM public.evo_append_continuum_performance_record('{}'::jsonb);
    RAISE EXCEPTION 'authenticated role unexpectedly appended a CONTINUUM performance record';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;
END
$continuum_denial$;
RESET ROLE;

SELECT 'DMP, fenced engineering, and CONTINUUM migration/role integration checks passed' AS result;
