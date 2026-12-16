-- Move privileged tenant helpers out of the exposed public API schema.
-- Keep only an invoker-rights RPC wrapper in public.

create schema if not exists private;
revoke all on schema private from public, anon, authenticated;
grant usage on schema private to authenticated;

create or replace function private.is_tenant_member(target_tenant uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.memberships m
    where m.tenant_id = target_tenant
      and m.user_id = auth.uid()
  );
$$;

revoke all on function private.is_tenant_member(uuid) from public, anon;
grant execute on function private.is_tenant_member(uuid) to authenticated;

create or replace function private.create_tenant_internal(tenant_name text, tenant_language text default 'en')
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  new_tenant_id uuid;
begin
  if auth.uid() is null then
    raise exception 'Authentication required' using errcode = '42501';
  end if;
  if tenant_name is null
     or char_length(trim(tenant_name)) < 2
     or char_length(tenant_name) > 120 then
    raise exception 'Invalid tenant name' using errcode = '22023';
  end if;
  if tenant_language not in ('en','fr') then
    raise exception 'Unsupported language' using errcode = '22023';
  end if;

  insert into public.tenants (name, default_language)
  values (trim(tenant_name), tenant_language)
  returning id into new_tenant_id;

  insert into public.memberships (tenant_id, user_id, role)
  values (new_tenant_id, auth.uid(), 'owner');

  return new_tenant_id;
end;
$$;

revoke all on function private.create_tenant_internal(text,text) from public, anon;
grant execute on function private.create_tenant_internal(text,text) to authenticated;

-- Public RPC is invoker-rights; privileged work is isolated in the private schema.
create or replace function public.create_tenant(tenant_name text, tenant_language text default 'en')
returns uuid
language sql
security invoker
set search_path = ''
as $$
  select private.create_tenant_internal(tenant_name, tenant_language);
$$;

revoke all on function public.create_tenant(text,text) from public, anon;
grant execute on function public.create_tenant(text,text) to authenticated;

drop policy if exists "tenant members can read tenant" on public.tenants;
drop policy if exists "users can read their memberships" on public.memberships;
drop policy if exists "members can read tenant enquiries" on public.enquiries;
drop policy if exists "members can create tenant enquiries" on public.enquiries;
drop policy if exists "members can update tenant enquiries" on public.enquiries;

drop function if exists public.is_tenant_member(uuid);

create policy "tenant members can read tenant"
on public.tenants for select to authenticated
using ((select private.is_tenant_member(id)));

create policy "users can read their memberships"
on public.memberships for select to authenticated
using (user_id = (select auth.uid()));

create policy "members can read tenant enquiries"
on public.enquiries for select to authenticated
using ((select private.is_tenant_member(tenant_id)));

create policy "members can create tenant enquiries"
on public.enquiries for insert to authenticated
with check (
  (select private.is_tenant_member(tenant_id))
  and created_by = (select auth.uid())
);

create policy "members can update tenant enquiries"
on public.enquiries for update to authenticated
using (
  (select private.is_tenant_member(tenant_id))
  and created_by = (select auth.uid())
)
with check (
  (select private.is_tenant_member(tenant_id))
  and created_by = (select auth.uid())
);
