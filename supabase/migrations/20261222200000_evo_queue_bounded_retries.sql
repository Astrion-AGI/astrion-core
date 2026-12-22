-- Bound recovery of abandoned E.V.O. queue leases.
-- Read-only/idempotent commands may be retried at most three times.
-- Navigation, planner/provider calls, and browser approval/execution commands are never replayed
-- automatically after an ambiguous worker crash.
alter table private.evo_control_commands
  add column if not exists attempt_count integer not null default 0,
  add column if not exists max_attempts integer not null default 3;

alter table private.evo_control_commands
  drop constraint if exists evo_control_commands_attempt_count_check,
  add constraint evo_control_commands_attempt_count_check
    check (attempt_count between 0 and 10),
  drop constraint if exists evo_control_commands_max_attempts_check,
  add constraint evo_control_commands_max_attempts_check
    check (max_attempts between 1 and 10),
  drop constraint if exists evo_control_commands_status_check,
  add constraint evo_control_commands_status_check
    check (status in ('queued', 'running', 'completed', 'failed', 'dead_letter'));

create index if not exists evo_control_commands_retry_queue_idx
  on private.evo_control_commands (created_at)
  where status = 'queued';

create or replace function public.evo_claim_command()
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, private
as $$
declare
  claimed jsonb;
begin
  -- A crashed worker leaves a running row until its two-minute lease expires.
  -- Commands with ambiguous external effects are dead-lettered rather than replayed.
  update private.evo_control_commands
  set status = case
        when command in ('navigate', 'plan', 'prepare', 'execute') then 'dead_letter'
        when attempt_count >= max_attempts then 'dead_letter'
        else 'queued'
      end,
      error = case
        when command in ('plan', 'prepare', 'execute')
          then 'Worker lease expired during a non-replayable command; manual review required.'
        when attempt_count >= max_attempts
          then 'Worker lease expired after the maximum number of attempts.'
        else 'Worker lease expired; command safely requeued.'
      end,
      completed_at = case
        when command in ('plan', 'prepare', 'execute') or attempt_count >= max_attempts
          then now()
        else null
      end,
      claimed_at = null
  where status = 'running'
    and claimed_at < now() - interval '2 minutes';

  with next_command as (
    select id
    from private.evo_control_commands
    where status = 'queued'
      and attempt_count < max_attempts
    order by created_at asc
    for update skip locked
    limit 1
  )
  update private.evo_control_commands c
  set status = 'running',
      attempt_count = c.attempt_count + 1,
      claimed_at = now(),
      completed_at = null,
      error = null
  from next_command n
  where c.id = n.id
  returning to_jsonb(c) into claimed;

  return claimed;
end;
$$;

revoke all on function public.evo_claim_command() from public, anon, authenticated;
grant execute on function public.evo_claim_command() to service_role;

comment on column private.evo_control_commands.attempt_count is
  'Number of times this command has been claimed by a worker.';
comment on column private.evo_control_commands.max_attempts is
  'Maximum safe lease claims before the command is dead-lettered; defaults to three.';
