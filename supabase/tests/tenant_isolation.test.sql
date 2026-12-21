-- Run against a fresh local Supabase database after applying migrations:
--   supabase start
--   supabase db reset
--   psql "$SUPABASE_DB_URL" -v ON_ERROR_STOP=1 -f supabase/tests/tenant_isolation.test.sql
-- Synthetic users only. The enclosing transaction is rolled back.

begin;

select 1 / count(*)
from pg_indexes
where schemaname = 'public'
  and tablename = 'evo_records'
  and indexname = 'evo_records_created_by_idx';


insert into auth.users (
  id, aud, role, email, encrypted_password, email_confirmed_at,
  raw_app_meta_data, raw_user_meta_data, created_at, updated_at
) values
  ('11111111-1111-4111-8111-111111111111', 'authenticated', 'authenticated',
   'rls-user-a@example.invalid', '', now(), '{}'::jsonb, '{}'::jsonb, now(), now()),
  ('22222222-2222-4222-8222-222222222222', 'authenticated', 'authenticated',
   'rls-user-b@example.invalid', '', now(), '{}'::jsonb, '{}'::jsonb, now(), now())
on conflict (id) do nothing;

set local role authenticated;

do $$
declare
  tenant_a uuid;
  tenant_b uuid;
  enquiry_a uuid;
  enquiry_b uuid;
  task_a uuid;
  task_b uuid;
  visible_count integer;
  changed_count integer;
  rejected boolean := false;
begin
  perform set_config('request.jwt.claim.sub', '11111111-1111-4111-8111-111111111111', true);
  tenant_a := public.create_tenant('ASTRION Isolation A', 'en');
  insert into public.enquiries (tenant_id, created_by, customer_label, request_text, language)
  values (tenant_a, auth.uid(), 'Synthetic A', 'Synthetic request A', 'en')
  returning id into enquiry_a;

  perform set_config('request.jwt.claim.sub', '22222222-2222-4222-8222-222222222222', true);
  tenant_b := public.create_tenant('ASTRION Isolation B', 'fr');
  insert into public.enquiries (tenant_id, created_by, customer_label, request_text, language)
  values (tenant_b, auth.uid(), 'Synthetic B', 'Synthetic request B', 'fr')
  returning id into enquiry_b;

  perform set_config('request.jwt.claim.sub', '11111111-1111-4111-8111-111111111111', true);

  select count(*) into visible_count
  from public.enquiries where tenant_id = tenant_b;
  if visible_count <> 0 then
    raise exception 'RLS failure: user A can read user B enquiries';
  end if;

  update public.enquiries set status = 'won' where id = enquiry_b;
  get diagnostics changed_count = row_count;
  if changed_count <> 0 then
    raise exception 'RLS failure: user A changed user B enquiry';
  end if;

  begin
    insert into public.enquiries (tenant_id, created_by, customer_label, request_text, language)
    values (tenant_b, auth.uid(), 'Cross tenant attempt', 'Must be rejected', 'en');
  exception when insufficient_privilege then
    rejected := true;
  end;
  if not rejected then
    raise exception 'RLS failure: user A inserted into user B tenant';
  end if;

  rejected := false;
  begin
    insert into public.memberships (tenant_id, user_id, role)
    values (tenant_b, auth.uid(), 'admin');
  exception when insufficient_privilege then
    rejected := true;
  end;
  if not rejected then
    raise exception 'Privilege failure: authenticated user directly inserted a membership';
  end if;

  -- User A creates a task in tenant A.
  insert into public.agent_tasks (
    tenant_id, created_by, task_id, owner_agent, objective, deliverable,
    acceptance_criteria, requested_actions, risk_level, approval_required
  ) values (
    tenant_a, auth.uid(), 'AGENT-A01', 'ATLAS',
    'Review public market information for ASTRION.',
    'A concise evidence-based research brief.',
    '["Cite all public sources."]'::jsonb,
    array['read_project_docs'], 'low', false
  ) returning id into task_a;

  -- User B creates a task in tenant B.
  perform set_config('request.jwt.claim.sub', '22222222-2222-4222-8222-222222222222', true);
  insert into public.agent_tasks (
    tenant_id, created_by, task_id, owner_agent, objective, deliverable,
    acceptance_criteria, requested_actions, risk_level, approval_required
  ) values (
    tenant_b, auth.uid(), 'AGENT-B01', 'ATLAS',
    'Review public market information for tenant B.',
    'A concise evidence-based research brief.',
    '["Cite all public sources."]'::jsonb,
    array['read_project_docs'], 'low', false
  ) returning id into task_b;

  -- User A must not see or enqueue work into tenant B.
  perform set_config('request.jwt.claim.sub', '11111111-1111-4111-8111-111111111111', true);
  select count(*) into visible_count
  from public.agent_tasks where tenant_id = tenant_b;
  if visible_count <> 0 then
    raise exception 'Agent queue RLS failure: user A can read user B tasks';
  end if;

  rejected := false;
  begin
    insert into public.agent_tasks (
      tenant_id, created_by, task_id, owner_agent, objective, deliverable,
      acceptance_criteria, requested_actions, risk_level, approval_required
    ) values (
      tenant_b, auth.uid(), 'AGENT-X01', 'ATLAS',
      'Attempt a cross-tenant task insertion.',
      'This task must be rejected.',
      '["The insert must fail."]'::jsonb,
      array['read_project_docs'], 'low', false
    );
  exception when insufficient_privilege then
    rejected := true;
  end;
  if not rejected then
    raise exception 'Agent queue RLS failure: user A inserted into tenant B';
  end if;

  rejected := false;
  begin
    perform * from public.claim_next_agent_task('unauthorized-client', 60);
  exception when insufficient_privilege then
    rejected := true;
  end;
  if not rejected then
    raise exception 'Agent queue privilege failure: authenticated user claimed a task';
  end if;

  rejected := false;
  begin
    update public.agent_tasks set status = 'completed' where id = task_a;
  exception when insufficient_privilege then
    rejected := true;
  end;
  if not rejected then
    raise exception 'Agent queue privilege failure: authenticated user changed worker status';
  end if;

  update public.enquiries set status = 'qualified' where id = enquiry_a;
  get diagnostics changed_count = row_count;
  if changed_count <> 1 then
    raise exception 'RLS failure: owner cannot update their own enquiry';
  end if;
end;
$$;

-- Only the server worker role can claim and complete tasks.
reset role;
set local role service_role;

do $$
declare
  claimed public.agent_tasks;
  current_status text;
  finished boolean;
begin
  select * into claimed
  from public.claim_next_agent_task('ci-worker', 60);

  if claimed.id is null then
    raise exception 'Worker queue failure: no queued task was claimed';
  end if;
  if claimed.status <> 'running' or claimed.worker_id <> 'ci-worker' or claimed.attempt_count <> 1 then
    raise exception 'Worker queue failure: claim metadata is incorrect';
  end if;

  finished := public.finish_agent_task(
    claimed.id,
    'different-worker',
    'completed',
    '{"mode":"dry_run"}'::jsonb,
    null
  );
  if finished then
    raise exception 'Worker ownership failure: another worker completed this task';
  end if;

  finished := public.finish_agent_task(
    claimed.id,
    'ci-worker',
    'completed',
    '{"mode":"dry_run","external_side_effects":false}'::jsonb,
    null
  );
  if not finished then
    raise exception 'Worker queue failure: owner worker could not complete task';
  end if;

  select status into current_status
  from public.agent_tasks where id = claimed.id;
  if current_status <> 'completed' then
    raise exception 'Worker queue failure: completed task status was not persisted';
  end if;

  -- Verify crash recovery retries a leased task and dead-letters after max attempts.
  select * into claimed
  from public.claim_next_agent_task('ci-worker', 60);
  if claimed.id is null or claimed.attempt_count <> 1 then
    raise exception 'Worker retry failure: second queued task was not claimed';
  end if;

  update public.agent_tasks
  set lease_expires_at = now() - interval '1 second'
  where id = claimed.id;
  select * into claimed
  from public.claim_next_agent_task('ci-worker', 60);
  if claimed.id is null or claimed.attempt_count <> 2 then
    raise exception 'Worker retry failure: expired lease was not recovered on attempt two';
  end if;

  update public.agent_tasks
  set lease_expires_at = now() - interval '1 second'
  where id = claimed.id;
  select * into claimed
  from public.claim_next_agent_task('ci-worker', 60);
  if claimed.id is null or claimed.attempt_count <> 3 then
    raise exception 'Worker retry failure: expired lease was not recovered on attempt three';
  end if;

  update public.agent_tasks
  set lease_expires_at = now() - interval '1 second'
  where id = claimed.id;
  select * into claimed
  from public.claim_next_agent_task('ci-worker', 60);
  if claimed.id is not null then
    raise exception 'Worker retry failure: exhausted task was claimed again';
  end if;

  select status, failure_code into current_status, claimed.failure_code
  from public.agent_tasks
  where task_id = 'AGENT-B01';
  if current_status <> 'failed' or claimed.failure_code <> 'lease_expired_max_attempts' then
    raise exception 'Worker retry failure: exhausted task was not marked failed';
  end if;
end;
$$;

rollback;
