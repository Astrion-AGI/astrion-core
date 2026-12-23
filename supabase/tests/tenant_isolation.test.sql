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

-- Verify bounded queue lease recovery and non-replayable command handling.
-- The service-role-only queue is exercised with synthetic commands in this rolled-back transaction.
set local role service_role;

do $queue_test$
declare
  retry_id uuid;
  execute_id uuid;
  claimed jsonb;
  row_status text;
  attempts integer;
begin
  insert into private.evo_control_commands (command, payload)
  values ('status', '{}'::jsonb)
  returning id into retry_id;

  claimed := public.evo_claim_command();
  if claimed is null or (claimed->>'id')::uuid <> retry_id or (claimed->>'attempt_count')::integer <> 1 then
    raise exception 'Queue did not claim the first safe command attempt';
  end if;

  update private.evo_control_commands
  set claimed_at = now() - interval '3 minutes'
  where id = retry_id;
  claimed := public.evo_claim_command();
  if claimed is null or (claimed->>'id')::uuid <> retry_id or (claimed->>'attempt_count')::integer <> 2 then
    raise exception 'Queue did not safely reclaim the second attempt';
  end if;

  update private.evo_control_commands
  set claimed_at = now() - interval '3 minutes'
  where id = retry_id;
  claimed := public.evo_claim_command();
  if claimed is null or (claimed->>'id')::uuid <> retry_id or (claimed->>'attempt_count')::integer <> 3 then
    raise exception 'Queue did not safely reclaim the final permitted attempt';
  end if;

  update private.evo_control_commands
  set claimed_at = now() - interval '3 minutes'
  where id = retry_id;
  claimed := public.evo_claim_command();
  if claimed is not null then
    raise exception 'Exhausted command was unexpectedly claimed again';
  end if;

  select status, attempt_count into row_status, attempts
  from private.evo_control_commands where id = retry_id;
  if row_status <> 'dead_letter' or attempts <> 3 then
    raise exception 'Exhausted command was not dead-lettered at the configured limit';
  end if;

  insert into private.evo_control_commands (command, payload)
  values ('execute', '{"approvalId":"aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa"}'::jsonb)
  returning id into execute_id;

  claimed := public.evo_claim_command();
  if claimed is null or (claimed->>'id')::uuid <> execute_id then
    raise exception 'Queue did not claim the synthetic execute command';
  end if;

  update private.evo_control_commands
  set claimed_at = now() - interval '3 minutes'
  where id = execute_id;
  claimed := public.evo_claim_command();
  if claimed is not null then
    raise exception 'Expired execute command was automatically replayed';
  end if;

  select status into row_status
  from private.evo_control_commands where id = execute_id;
  if row_status <> 'dead_letter' then
    raise exception 'Expired execute command was not held for manual review';
  end if;

  insert into private.evo_control_commands (command, payload)
  values ('navigate', '{"url":"https://example.com"}'::jsonb)
  returning id into execute_id;

  claimed := public.evo_claim_command();
  if claimed is null or (claimed->>'id')::uuid <> execute_id then
    raise exception 'Queue did not claim the synthetic navigate command';
  end if;

  update private.evo_control_commands
  set claimed_at = now() - interval '3 minutes'
  where id = execute_id;
  claimed := public.evo_claim_command();
  if claimed is not null then
    raise exception 'Expired navigation command was automatically replayed';
  end if;

  select status into row_status
  from private.evo_control_commands where id = execute_id;
  if row_status <> 'dead_letter' then
    raise exception 'Expired navigation command was not held for manual review';
  end if;
end;
$queue_test$;

reset role;

set local role authenticated;

do $$
declare
  tenant_a uuid;
  tenant_b uuid;
  enquiry_a uuid;
  enquiry_b uuid;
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

  update public.enquiries set status = 'qualified' where id = enquiry_a;
  get diagnostics changed_count = row_count;
  if changed_count <> 1 then
    raise exception 'RLS failure: owner cannot update their own enquiry';
  end if;
end;
$$;

rollback;
