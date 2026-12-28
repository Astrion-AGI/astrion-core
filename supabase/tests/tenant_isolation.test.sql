-- Run against a fresh local Supabase database after applying migrations:
--   supabase start
--   supabase db reset
--   psql "$SUPABASE_DB_URL" -v ON_ERROR_STOP=1 -f supabase/tests/tenant_isolation.test.sql
-- Synthetic users only. The enclosing transaction is rolled back.

begin;


-- DMP persistence is RPC-only: even the backend service role cannot mutate
-- private sprint/audit tables directly. SECURITY DEFINER RPCs are the sole
-- approved database boundary, and anon/authenticated cannot execute them.
do $$
declare
  table_name text;
  rpc_name text;
begin
  foreach table_name in array array[
    'private.evo_dmp_sprints',
    'private.evo_dmp_sprint_events',
    'private.evo_dmp_guardian_audit_records'
  ] loop
    if has_table_privilege('service_role', table_name, 'SELECT')
       or has_table_privilege('service_role', table_name, 'INSERT')
       or has_table_privilege('service_role', table_name, 'UPDATE')
       or has_table_privilege('service_role', table_name, 'DELETE') then
      raise exception 'DMP security failure: service_role has direct table access to %', table_name;
    end if;
  end loop;

  foreach rpc_name in array array[
    'public.evo_create_dmp_sprint(jsonb)',
    'public.evo_get_dmp_sprint(text)',
    'public.evo_update_dmp_sprint(text,integer,jsonb)',
    'public.evo_list_active_dmp_sprints(integer)',
    'public.evo_get_dmp_guardian_audit_records(text)',
    'public.evo_append_dmp_guardian_audit(text,text,jsonb,text)'
  ] loop
    if not has_function_privilege('service_role', rpc_name, 'EXECUTE') then
      raise exception 'DMP security failure: service_role cannot execute %', rpc_name;
    end if;
    if has_function_privilege('anon', rpc_name, 'EXECUTE')
       or has_function_privilege('authenticated', rpc_name, 'EXECUTE') then
      raise exception 'DMP security failure: untrusted role can execute %', rpc_name;
    end if;
  end loop;
end;
$$;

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

-- Seed tenant memberships as the database owner while preserving synthetic JWT claims.
-- The isolation assertions below still execute as authenticated, without widening private schema access.
do $seed_tenants$
declare
  tenant_a uuid;
  tenant_b uuid;
begin
  perform set_config('request.jwt.claim.sub', '11111111-1111-4111-8111-111111111111', true);
  tenant_a := public.create_tenant('ASTRION Isolation A', 'en');
  perform set_config('request.jwt.claim.sub', '22222222-2222-4222-8222-222222222222', true);
  tenant_b := public.create_tenant('ASTRION Isolation B', 'fr');
  perform set_config('test.tenant_a', tenant_a::text, true);
  perform set_config('test.tenant_b', tenant_b::text, true);
end;
$seed_tenants$;

set local role authenticated;

do $$
declare
  tenant_a uuid := current_setting('test.tenant_a')::uuid;
  tenant_b uuid := current_setting('test.tenant_b')::uuid;
  enquiry_a uuid;
  enquiry_b uuid;
  visible_count integer;
  changed_count integer;
  rejected boolean := false;
begin
  perform set_config('request.jwt.claim.sub', '11111111-1111-4111-8111-111111111111', true);
  insert into public.enquiries (tenant_id, created_by, customer_label, request_text, language)
  values (tenant_a, auth.uid(), 'Synthetic A', 'Synthetic request A', 'en')
  returning id into enquiry_a;

  perform set_config('request.jwt.claim.sub', '22222222-2222-4222-8222-222222222222', true);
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
