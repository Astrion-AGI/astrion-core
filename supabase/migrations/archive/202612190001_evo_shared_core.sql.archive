-- ASTRION E.V.O. shared workspace records. Synthetic/development data only.
create table public.evo_records (
 id uuid primary key default gen_random_uuid(),
 tenant_id uuid not null references public.tenants(id) on delete cascade,
 created_by uuid not null references auth.users(id) on delete cascade,
 record_type text not null check (record_type in ('memory','decision','feedback','evaluation','experiment','artifact')),
 title text not null check (char_length(trim(title)) between 1 and 180),
 payload jsonb not null default '{}'::jsonb check (jsonb_typeof(payload) = 'object' and octet_length(payload::text) <= 20000),
 tags text[] not null default '{}',
 created_at timestamptz not null default now(),
 updated_at timestamptz not null default now(),
 constraint evo_records_tags_limit check (cardinality(tags) <= 20)
);
create index evo_records_tenant_created_idx on public.evo_records (tenant_id, created_at desc);
create index evo_records_tenant_type_created_idx on public.evo_records (tenant_id, record_type, created_at desc);
alter table public.evo_records enable row level security;
create policy "workspace members can read E.V.O. records" on public.evo_records for select to authenticated using (private.is_tenant_member(tenant_id));
create policy "workspace members can create their own E.V.O. records" on public.evo_records for insert to authenticated with check (private.is_tenant_member(tenant_id) and created_by = (select auth.uid()));
create policy "creators can update their E.V.O. records" on public.evo_records for update to authenticated using (private.is_tenant_member(tenant_id) and created_by = (select auth.uid())) with check (private.is_tenant_member(tenant_id) and created_by = (select auth.uid()));
create policy "creators can delete their E.V.O. records" on public.evo_records for delete to authenticated using (private.is_tenant_member(tenant_id) and created_by = (select auth.uid()));
revoke all on table public.evo_records from anon, authenticated;
grant select, insert, update, delete on public.evo_records to authenticated;
