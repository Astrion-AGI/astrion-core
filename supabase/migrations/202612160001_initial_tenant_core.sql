-- ASTRION initial tenant-scoped application schema.
-- Apply only to a dedicated Supabase development project with synthetic data.

create extension if not exists pgcrypto;

create table if not exists public.tenants (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(name) between 2 and 120),
  default_language text not null default 'en' check (default_language in ('en','fr')),
  created_at timestamptz not null default now()
);

create table if not exists public.memberships (
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  role text not null check (role in ('owner','admin','member')),
  created_at timestamptz not null default now(),
  primary key (tenant_id, user_id)
);

create table if not exists public.enquiries (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  created_by uuid not null references auth.users(id),
  customer_label text not null default '' check (char_length(customer_label) <= 120),
  request_text text not null check (char_length(request_text) between 1 and 8000),
  language text not null default 'en' check (language in ('en','fr')),
  status text not null default 'new' check (status in ('new','qualified','waiting','quoted','won','lost')),
  follow_up_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists enquiries_tenant_created_idx
  on public.enquiries (tenant_id, created_at desc);

create or replace function public.is_tenant_member(target_tenant uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1 from public.memberships m
    where m.tenant_id = target_tenant and m.user_id = auth.uid()
  );
$$;

revoke all on function public.is_tenant_member(uuid) from public;
grant execute on function public.is_tenant_member(uuid) to authenticated;

create or replace function public.create_tenant(tenant_name text, tenant_language text default 'en')
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  new_tenant_id uuid;
begin
  if auth.uid() is null then
    raise exception 'Authentication required' using errcode = '42501';
  end if;
  if tenant_name is null or char_length(trim(tenant_name)) < 2 or char_length(tenant_name) > 120 then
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

revoke all on function public.create_tenant(text,text) from public;
grant execute on function public.create_tenant(text,text) to authenticated;

alter table public.tenants enable row level security;
alter table public.memberships enable row level security;
alter table public.enquiries enable row level security;

create policy "tenant members can read tenant"
on public.tenants for select to authenticated
using (public.is_tenant_member(id));

create policy "users can read their memberships"
on public.memberships for select to authenticated
using (user_id = auth.uid());

create policy "members can read tenant enquiries"
on public.enquiries for select to authenticated
using (public.is_tenant_member(tenant_id));

create policy "members can create tenant enquiries"
on public.enquiries for insert to authenticated
with check (
  public.is_tenant_member(tenant_id)
  and created_by = auth.uid()
);

create policy "members can update tenant enquiries"
on public.enquiries for update to authenticated
using (public.is_tenant_member(tenant_id) and created_by = auth.uid())
with check (public.is_tenant_member(tenant_id) and created_by = auth.uid());

-- Supabase projects may apply permissive default table grants. Remove them explicitly
-- before granting the minimum privileges required by this API.
revoke all on table public.tenants, public.memberships, public.enquiries
  from anon, authenticated;

grant select on public.tenants to authenticated;
grant select on public.memberships to authenticated;
grant select, insert, update on public.enquiries to authenticated;
