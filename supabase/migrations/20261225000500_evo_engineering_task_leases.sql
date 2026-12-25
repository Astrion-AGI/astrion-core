-- Durable leases for hosted engineering tasks. The task snapshot remains the
-- source of truth; these leases only prevent two hosted workers doing the same work.

create table if not exists private.evo_engineering_task_lease_events (
  id bigint generated always as identity primary key,
  task_id text not null references private.evo_engineering_tasks(task_id) on delete restrict,
  worker text not null check (length(worker) between 3 and 64),
  event_type text not null check (event_type in ('claimed','heartbeat','released')),
  lease_expires_at timestamptz,
  created_at timestamptz not null default now()
);

create index if not exists evo_engineering_task_lease_events_task_idx
  on private.evo_engineering_task_lease_events(task_id, created_at desc);

alter table private.evo_engineering_task_lease_events enable row level security;
revoke all on private.evo_engineering_task_lease_events from public, anon, authenticated;
grant select, insert on private.evo_engineering_task_lease_events to service_role;
grant usage, select on sequence private.evo_engineering_task_lease_events_id_seq to service_role;

create or replace function public.evo_claim_engineering_task(p_worker text)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, private, auth
as $$
declare
  v_row private.evo_engineering_tasks;
begin
  if coalesce(auth.role(), '') <> 'service_role' then
    raise exception 'service role required' using errcode = '42501';
  end if;
  if p_worker is null or p_worker !~ '^[a-z0-9][a-z0-9._-]{2,63}$' then
    raise exception 'invalid engineering worker identity' using errcode = '22023';
  end if;

  with candidate as (
    select task_id
    from private.evo_engineering_tasks
    where state in ('executing','testing')
      and (lease_owner is null or lease_expires_at <= now())
    order by updated_at asc, created_at asc
    for update skip locked
    limit 1
  )
  update private.evo_engineering_tasks t
  set lease_owner = p_worker,
      lease_expires_at = now() + interval '3 minutes'
  from candidate c
  where t.task_id = c.task_id
  returning t.* into v_row;

  if not found then
    return null;
  end if;

  insert into private.evo_engineering_task_lease_events(task_id, worker, event_type, lease_expires_at)
  values (v_row.task_id, p_worker, 'claimed', v_row.lease_expires_at);

  return to_jsonb(v_row);
end;
$$;

create or replace function public.evo_heartbeat_engineering_task(p_task_id text, p_worker text)
returns boolean
language plpgsql
security definer
set search_path = pg_catalog, private, auth
as $$
declare
  v_expiry timestamptz;
begin
  if coalesce(auth.role(), '') <> 'service_role' then
    raise exception 'service role required' using errcode = '42501';
  end if;
  if p_worker is null or p_worker !~ '^[a-z0-9][a-z0-9._-]{2,63}$' then
    raise exception 'invalid engineering worker identity' using errcode = '22023';
  end if;

  update private.evo_engineering_tasks
  set lease_expires_at = now() + interval '3 minutes'
  where task_id = p_task_id
    and lease_owner = p_worker
    and lease_expires_at > now()
    and state in ('executing','testing')
  returning lease_expires_at into v_expiry;

  if not found then
    return false;
  end if;

  insert into private.evo_engineering_task_lease_events(task_id, worker, event_type, lease_expires_at)
  values (p_task_id, p_worker, 'heartbeat', v_expiry);
  return true;
end;
$$;

create or replace function public.evo_release_engineering_task(p_task_id text, p_worker text)
returns boolean
language plpgsql
security definer
set search_path = pg_catalog, private, auth
as $$
begin
  if coalesce(auth.role(), '') <> 'service_role' then
    raise exception 'service role required' using errcode = '42501';
  end if;
  if p_worker is null or p_worker !~ '^[a-z0-9][a-z0-9._-]{2,63}$' then
    raise exception 'invalid engineering worker identity' using errcode = '22023';
  end if;

  update private.evo_engineering_tasks
  set lease_owner = null, lease_expires_at = null
  where task_id = p_task_id and lease_owner = p_worker;

  if not found then
    return false;
  end if;

  insert into private.evo_engineering_task_lease_events(task_id, worker, event_type)
  values (p_task_id, p_worker, 'released');
  return true;
end;
$$;

revoke all on function public.evo_claim_engineering_task(text) from public, anon, authenticated;
revoke all on function public.evo_heartbeat_engineering_task(text, text) from public, anon, authenticated;
revoke all on function public.evo_release_engineering_task(text, text) from public, anon, authenticated;
grant execute on function public.evo_claim_engineering_task(text) to service_role;
grant execute on function public.evo_heartbeat_engineering_task(text, text) to service_role;
grant execute on function public.evo_release_engineering_task(text, text) to service_role;

comment on table private.evo_engineering_task_lease_events is
  'Service-role-only audit of durable hosted engineering task leases; contains worker IDs and lease events, never task payloads or credentials.';
