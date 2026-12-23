-- Rate-limit E.V.O. public, read-only GitHub Actions dispatches per authenticated user.
-- The dispatcher never accepts browser-control commands or executes external actions.

create table if not exists private.evo_public_dispatch_limits (
  user_id uuid primary key,
  next_allowed_at timestamptz not null
);

alter table private.evo_public_dispatch_limits enable row level security;
revoke all on private.evo_public_dispatch_limits from public, anon, authenticated;
grant usage on schema private to service_role;
grant select, insert, update on private.evo_public_dispatch_limits to service_role;

create or replace function public.evo_reserve_public_dispatch_slot(p_user_id uuid)
returns boolean
language plpgsql
security definer
set search_path = pg_catalog, private
as $$
declare
  reserved boolean := false;
begin
  if p_user_id is null then
    return false;
  end if;

  insert into private.evo_public_dispatch_limits as limits(user_id, next_allowed_at)
  values (p_user_id, now() + interval '30 minutes')
  on conflict (user_id) do update
    set next_allowed_at = excluded.next_allowed_at
    where limits.next_allowed_at <= now()
  returning true into reserved;

  return coalesce(reserved, false);
end;
$$;

revoke all on function public.evo_reserve_public_dispatch_slot(uuid) from public, anon, authenticated;
grant execute on function public.evo_reserve_public_dispatch_slot(uuid) to service_role;

comment on table private.evo_public_dispatch_limits is
  'Private per-user cooldown for stateless read-only E.V.O. public-web workflow dispatches.';
