-- Durable presence for E.V.O. worker processes.
-- Short leases naturally expire after Codespace shutdown or an unclean worker exit.

create table if not exists private.evo_worker_heartbeats (
  worker_kind text primary key
    check (worker_kind in ('codespace', 'hosted_controller')),
  instance_id uuid not null,
  status text not null check (status in ('online', 'offline')),
  last_seen_at timestamptz not null default now(),
  lease_expires_at timestamptz not null,
  details jsonb not null default '{}'::jsonb
    check (jsonb_typeof(details) = 'object' and octet_length(details::text) <= 1500)
);

alter table private.evo_worker_heartbeats enable row level security;
revoke all on private.evo_worker_heartbeats from public, anon, authenticated;
grant select, insert, update on private.evo_worker_heartbeats to service_role;

create or replace function public.evo_record_worker_heartbeat(
  p_worker_kind text,
  p_instance_id uuid,
  p_status text,
  p_details jsonb default '{}'::jsonb
)
returns boolean
language plpgsql
security definer
set search_path = pg_catalog, private
as $function$
declare
  changed integer;
begin
  if coalesce(auth.role(), '') <> 'service_role' then
    raise exception 'service role required' using errcode = '42501';
  end if;
  if p_worker_kind is null or p_worker_kind not in ('codespace', 'hosted_controller')
     or p_instance_id is null
     or p_status is null or p_status not in ('online', 'offline')
     or p_details is null
     or jsonb_typeof(p_details) <> 'object'
     or octet_length(p_details::text) > 1500 then
    raise exception 'invalid E.V.O. worker heartbeat';
  end if;

  insert into private.evo_worker_heartbeats(
    worker_kind, instance_id, status, last_seen_at, lease_expires_at, details
  )
  values (
    p_worker_kind, p_instance_id, p_status, now(),
    case when p_status = 'online' then now() + interval '90 seconds' else now() end,
    p_details
  )
  on conflict (worker_kind) do update
  set instance_id = excluded.instance_id,
      status = excluded.status,
      last_seen_at = excluded.last_seen_at,
      lease_expires_at = excluded.lease_expires_at,
      details = excluded.details
  where excluded.status = 'online'
     or private.evo_worker_heartbeats.instance_id = excluded.instance_id;

  get diagnostics changed = row_count;
  return changed = 1;
end;
$function$;

create or replace function public.evo_get_worker_heartbeat(p_worker_kind text)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, private
as $function$
declare
  result jsonb;
begin
  if coalesce(auth.role(), '') <> 'service_role' then
    raise exception 'service role required' using errcode = '42501';
  end if;
  if p_worker_kind is null or p_worker_kind not in ('codespace', 'hosted_controller') then
    raise exception 'invalid E.V.O. worker kind';
  end if;

  select jsonb_build_object(
    'workerKind', worker_kind,
    'instanceId', instance_id,
    'status', case when status = 'online' and lease_expires_at > now() then 'online' else 'offline' end,
    'lastSeenAt', last_seen_at,
    'leaseExpiresAt', lease_expires_at,
    'details', details
  ) into result
  from private.evo_worker_heartbeats
  where worker_kind = p_worker_kind;

  return result;
end;
$function$;

revoke all on function public.evo_record_worker_heartbeat(text, uuid, text, jsonb) from public, anon, authenticated;
revoke all on function public.evo_get_worker_heartbeat(text) from public, anon, authenticated;
grant execute on function public.evo_record_worker_heartbeat(text, uuid, text, jsonb) to service_role;
grant execute on function public.evo_get_worker_heartbeat(text) to service_role;
