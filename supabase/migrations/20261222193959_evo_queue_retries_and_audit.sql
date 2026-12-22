-- Bounded retry, lease recovery and append-only operational audit for E.V.O.
-- Only explicitly read-only commands may be retried automatically.
-- No command payloads or credentials are copied into the audit table.

alter table private.evo_control_commands
  drop constraint if exists evo_control_commands_status_check;

alter table private.evo_control_commands
  add constraint evo_control_commands_status_check
  check (status in ('queued','running','completed','failed','dead_letter'));

alter table private.evo_control_commands
  add column if not exists attempt_count integer not null default 0,
  add column if not exists max_attempts integer not null default 3,
  add column if not exists available_at timestamptz not null default now(),
  add column if not exists lease_expires_at timestamptz,
  add column if not exists dead_lettered_at timestamptz;

alter table private.evo_control_commands
  add constraint evo_control_commands_attempt_count_check
    check (attempt_count >= 0 and attempt_count <= max_attempts),
  add constraint evo_control_commands_max_attempts_check
    check (max_attempts between 1 and 5);

create index if not exists evo_control_commands_available_idx
  on private.evo_control_commands (available_at, created_at)
  where status = 'queued';

create table if not exists private.evo_control_command_events (
  id bigint generated always as identity primary key,
  command_id uuid not null references private.evo_control_commands(id) on delete restrict,
  event_type text not null check (event_type in ('claimed','completed','retry_scheduled','failed','dead_lettered','lease_recovered')),
  attempt integer not null check (attempt >= 0),
  details jsonb not null default '{}'::jsonb
    check (jsonb_typeof(details) = 'object' and octet_length(details::text) <= 2000),
  created_at timestamptz not null default now()
);

create index if not exists evo_control_command_events_command_idx
  on private.evo_control_command_events (command_id, created_at desc);

alter table private.evo_control_command_events enable row level security;
revoke all on private.evo_control_command_events from public, anon, authenticated;
grant select, insert on private.evo_control_command_events to service_role;

create or replace function public.evo_claim_command()
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, private
as $$
declare
  claimed jsonb;
begin
  -- Recover expired leases. Retry only while the bounded attempt budget remains.
  with expired as (
    update private.evo_control_commands
    set status = case
          when attempt_count >= max_attempts then 'dead_letter'
          when command = any(array[
            'status','inspect','github_status','github_repositories',
            'github_issues','github_pulls','github_workflows'
          ]::text[]) then 'queued'
          else 'failed'
        end,
        available_at = case
          when attempt_count < max_attempts and command = any(array[
            'status','inspect','github_status','github_repositories',
            'github_issues','github_pulls','github_workflows'
          ]::text[])
          then now() + make_interval(secs => least(300, 5 * power(2, greatest(attempt_count - 1, 0))::integer))
          else available_at
        end,
        lease_expires_at = null,
        dead_lettered_at = case when attempt_count >= max_attempts then now() else null end,
        error = left(case
          when attempt_count >= max_attempts then 'Worker lease expired; retry budget exhausted.'
          when command = any(array[
            'status','inspect','github_status','github_repositories',
            'github_issues','github_pulls','github_workflows'
          ]::text[]) then 'Worker lease expired; read-only command queued for retry.'
          else 'Worker lease expired; command was not replayed automatically.'
        end, 500),
        completed_at = case
          when attempt_count >= max_attempts or command <> all(array[
            'status','inspect','github_status','github_repositories',
            'github_issues','github_pulls','github_workflows'
          ]::text[]) then now()
          else null
        end
    where status = 'running'
      and coalesce(lease_expires_at, claimed_at + interval '2 minutes') < now()
    returning id, status, attempt_count
  )
  insert into private.evo_control_command_events(command_id, event_type, attempt, details)
  select id,
         case when status = 'dead_letter' then 'dead_lettered'
              when status = 'queued' then 'lease_recovered'
              else 'failed' end,
         attempt_count,
         jsonb_build_object('reason', 'lease_expired')
  from expired;

  with next_command as (
    select id
    from private.evo_control_commands
    where status = 'queued' and available_at <= now()
    order by available_at asc, created_at asc
    for update skip locked
    limit 1
  )
  update private.evo_control_commands c
  set status = 'running',
      claimed_at = now(),
      lease_expires_at = now() + interval '2 minutes',
      attempt_count = c.attempt_count + 1,
      error = null
  from next_command n
  where c.id = n.id
  returning to_jsonb(c) into claimed;

  if claimed is not null then
    insert into private.evo_control_command_events(command_id, event_type, attempt, details)
    values ((claimed->>'id')::uuid, 'claimed', (claimed->>'attempt_count')::integer, '{}'::jsonb);
  end if;

  return claimed;
end;
$$;

create or replace function public.evo_complete_command(
  p_id uuid,
  p_result jsonb,
  p_error text,
  p_retryable boolean
)
returns boolean
language plpgsql
security definer
set search_path = pg_catalog, private
as $$
declare
  command_name text;
  attempts integer;
  attempt_limit integer;
  safe_retry boolean;
  next_status text;
  changed integer;
  retry_delay integer;
begin
  select command, attempt_count, max_attempts
    into command_name, attempts, attempt_limit
  from private.evo_control_commands
  where id = p_id and status = 'running'
  for update;

  if not found then
    return false;
  end if;

  safe_retry := command_name = any(array[
    'status','inspect','github_status','github_repositories',
    'github_issues','github_pulls','github_workflows'
  ]::text[]);

  if p_error is null then
    next_status := 'completed';
    update private.evo_control_commands
    set status = next_status,
        result = coalesce(p_result, '{}'::jsonb),
        error = null,
        completed_at = now(),
        lease_expires_at = null
    where id = p_id and status = 'running';
    insert into private.evo_control_command_events(command_id,event_type,attempt,details)
    values (p_id,'completed',attempts,'{}'::jsonb);
  elsif p_retryable and safe_retry and attempts < attempt_limit then
    retry_delay := least(300, 5 * power(2, greatest(attempts - 1, 0))::integer);
    update private.evo_control_commands
    set status = 'queued',
        result = null,
        error = left(p_error, 500),
        available_at = now() + make_interval(secs => retry_delay),
        completed_at = null,
        lease_expires_at = null
    where id = p_id and status = 'running';
    insert into private.evo_control_command_events(command_id,event_type,attempt,details)
    values (p_id,'retry_scheduled',attempts,jsonb_build_object('delay_seconds',retry_delay));
  else
    next_status := case when p_retryable and safe_retry and attempts >= attempt_limit then 'dead_letter' else 'failed' end;
    update private.evo_control_commands
    set status = next_status,
        result = null,
        error = left(p_error, 500),
        completed_at = now(),
        lease_expires_at = null,
        dead_lettered_at = case when next_status = 'dead_letter' then now() else null end
    where id = p_id and status = 'running';
    insert into private.evo_control_command_events(command_id,event_type,attempt,details)
    values (p_id,
      case when next_status = 'dead_letter' then 'dead_lettered' else 'failed' end,
      attempts,
      jsonb_build_object('retryable',p_retryable,'safe_retry',safe_retry));
  end if;

  get diagnostics changed = row_count;
  return changed = 1;
end;
$$;

-- Preserve the previous RPC signature for older workers; it never retries.
create or replace function public.evo_complete_command(
  p_id uuid,
  p_result jsonb default null,
  p_error text default null
)
returns boolean
language sql
security definer
set search_path = pg_catalog, public
as $$
  select public.evo_complete_command(p_id, p_result, p_error, false);
$$;

revoke all on function public.evo_claim_command() from public, anon, authenticated;
revoke all on function public.evo_complete_command(uuid, jsonb, text, boolean) from public, anon, authenticated;
revoke all on function public.evo_complete_command(uuid, jsonb, text) from public, anon, authenticated;
grant execute on function public.evo_claim_command() to service_role;
grant execute on function public.evo_complete_command(uuid, jsonb, text, boolean) to service_role;
grant execute on function public.evo_complete_command(uuid, jsonb, text) to service_role;

comment on table private.evo_control_command_events is
  'Append-only service-role-only audit events for E.V.O. queue claims, retries and terminal outcomes; never stores command payloads or credentials.';
