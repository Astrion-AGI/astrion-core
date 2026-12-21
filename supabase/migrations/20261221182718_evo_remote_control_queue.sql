-- Private, service-role-only command queue for the E.V.O. Codespaces bridge.
-- No browser action is executed by this queue. The worker accepts only start/status/stop.
create schema if not exists private;
revoke all on schema private from public, anon, authenticated;
-- Authenticated users need schema usage for the existing, explicitly granted tenant helper functions.
-- This does not grant access to the service-role-only command table below.
grant usage on schema private to authenticated, service_role;

create table if not exists private.evo_control_commands (
  id uuid primary key default gen_random_uuid(),
  command text not null check (command in ('start', 'status', 'stop')),
  payload jsonb not null default '{}'::jsonb check (jsonb_typeof(payload) = 'object' and octet_length(payload::text) <= 2000),
  status text not null default 'queued' check (status in ('queued', 'running', 'completed', 'failed')),
  created_at timestamptz not null default now(),
  claimed_at timestamptz,
  completed_at timestamptz,
  result jsonb,
  error text check (error is null or length(error) <= 500)
);

create index if not exists evo_control_commands_queue_idx
  on private.evo_control_commands (created_at)
  where status = 'queued';

alter table private.evo_control_commands enable row level security;
revoke all on private.evo_control_commands from public, anon, authenticated;
grant select, insert, update on private.evo_control_commands to service_role;

create or replace function public.evo_claim_command()
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, private
as $$
declare
  claimed jsonb;
begin
  -- Recover commands abandoned by a worker crash after a two-minute lease.
  update private.evo_control_commands
  set status = 'queued', claimed_at = null
  where status = 'running' and claimed_at < now() - interval '2 minutes';

  with next_command as (
    select id
    from private.evo_control_commands
    where status = 'queued'
    order by created_at asc
    for update skip locked
    limit 1
  )
  update private.evo_control_commands c
  set status = 'running', claimed_at = now(), error = null
  from next_command n
  where c.id = n.id
  returning to_jsonb(c) into claimed;

  return claimed;
end;
$$;

create or replace function public.evo_complete_command(
  p_id uuid,
  p_result jsonb default null,
  p_error text default null
)
returns boolean
language plpgsql
security definer
set search_path = pg_catalog, private
as $$
declare
  changed integer;
begin
  update private.evo_control_commands
  set status = case when p_error is null then 'completed' else 'failed' end,
      result = case when p_error is null then coalesce(p_result, '{}'::jsonb) else null end,
      error = case when p_error is null then null else left(p_error, 500) end,
      completed_at = now()
  where id = p_id and status = 'running';
  get diagnostics changed = row_count;
  return changed = 1;
end;
$$;

revoke all on function public.evo_claim_command() from public, anon, authenticated;
revoke all on function public.evo_complete_command(uuid, jsonb, text) from public, anon, authenticated;
grant execute on function public.evo_claim_command() to service_role;
grant execute on function public.evo_complete_command(uuid, jsonb, text) to service_role;
