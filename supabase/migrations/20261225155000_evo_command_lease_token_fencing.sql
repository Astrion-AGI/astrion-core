-- Fence every command heartbeat and completion to the exact claim that owns it.
-- A stale worker cannot renew or complete a command after another worker reclaims it.

alter table private.evo_control_commands
  add column if not exists lease_token uuid;

create or replace function public.evo_claim_command()
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, private
as $function$
declare
  claimed jsonb;
  lifecycle_commands text[] := array[
    'codespaces_status','codespaces_start','codespaces_stop','codespaces_restart'
  ]::text[];
  controller_commands text[] := array[
    'status','github_status','github_repositories','github_issues',
    'github_pulls','github_workflows','code_generate','code_repair',
    'engineering_task_create','engineering_task_get','engineering_task_read','engineering_task_transition',
    'engineering_task_attach','engineering_task_approve'
  ]::text[];
  retryable_reads text[] := array['inspect']::text[];
begin
  with expired as (
    update private.evo_control_commands
    set status = case
          when attempt_count >= max_attempts then 'dead_letter'
          when command = any(retryable_reads) then 'queued'
          else 'failed'
        end,
        available_at = case
          when attempt_count < max_attempts and command = any(retryable_reads)
          then now() + make_interval(secs => least(300, 5 * power(2, greatest(attempt_count - 1, 0))::integer))
          else available_at
        end,
        lease_expires_at = null,
        lease_token = null,
        dead_lettered_at = case when attempt_count >= max_attempts then now() else null end,
        error = left(case
          when attempt_count >= max_attempts then 'Codespace worker lease expired; retry budget exhausted.'
          when command = any(retryable_reads) then 'Codespace browser read lease expired; queued for retry.'
          else 'Codespace worker lease expired; command was not replayed automatically.'
        end, 500),
        completed_at = case
          when attempt_count >= max_attempts or command <> all(retryable_reads) then now()
          else null
        end
    where status = 'running'
      and command <> all(lifecycle_commands || controller_commands)
      and coalesce(lease_expires_at, claimed_at + interval '2 minutes') < now()
    returning id, status, attempt_count
  )
  insert into private.evo_control_command_events(command_id, event_type, attempt, details)
  select id,
         case when status = 'dead_letter' then 'dead_lettered'
              when status = 'queued' then 'lease_recovered'
              else 'failed' end,
         attempt_count,
         jsonb_build_object('reason', 'lease_expired', 'worker', 'codespace')
  from expired;

  with next_command as (
    select id
    from private.evo_control_commands
    where status = 'queued'
      and available_at <= now()
      and command <> all(lifecycle_commands || controller_commands)
    order by available_at asc, created_at asc
    for update skip locked
    limit 1
  )
  update private.evo_control_commands c
  set status = 'running',
      claimed_at = now(),
      lease_expires_at = now() + interval '2 minutes',
      lease_token = gen_random_uuid(),
      attempt_count = c.attempt_count + 1,
      error = null
  from next_command n
  where c.id = n.id
  returning to_jsonb(c) into claimed;

  if claimed is not null then
    insert into private.evo_control_command_events(command_id, event_type, attempt, details)
    values ((claimed->>'id')::uuid, 'claimed', (claimed->>'attempt_count')::integer,
      jsonb_build_object('worker', 'codespace', 'lease_fenced', true));
  end if;
  return claimed;
end;
$function$;

create or replace function public.evo_claim_controller_command()
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, private
as $function$
declare
  claimed jsonb;
  controller_commands text[] := array[
    'codespaces_status','codespaces_start','codespaces_stop','codespaces_restart',
    'status','github_status','github_repositories','github_issues',
    'github_pulls','github_workflows','code_generate','code_repair',
    'engineering_task_create','engineering_task_get','engineering_task_read','engineering_task_transition',
    'engineering_task_attach','engineering_task_approve'
  ]::text[];
  retryable_reads text[] := array[
    'status','github_status','github_repositories','github_issues',
    'github_pulls','github_workflows','codespaces_status','engineering_task_read'
  ]::text[];
begin
  with expired as (
    update private.evo_control_commands
    set status = case
          when attempt_count >= max_attempts then 'dead_letter'
          when command = any(retryable_reads) then 'queued'
          else 'failed'
        end,
        available_at = case
          when attempt_count < max_attempts and command = any(retryable_reads)
          then now() + make_interval(secs => least(300, 5 * power(2, greatest(attempt_count - 1, 0))::integer))
          else available_at
        end,
        lease_expires_at = null,
        lease_token = null,
        dead_lettered_at = case when attempt_count >= max_attempts then now() else null end,
        error = left(case
          when attempt_count >= max_attempts then 'Hosted worker lease expired; retry budget exhausted.'
          when command = any(retryable_reads) then 'Hosted read-only command queued for retry after lease expiry.'
          else 'Hosted worker lease expired; command was not replayed automatically.'
        end, 500),
        completed_at = case
          when attempt_count >= max_attempts or command <> all(retryable_reads) then now()
          else null
        end
    where status = 'running'
      and command = any(controller_commands)
      and coalesce(lease_expires_at, claimed_at + interval '2 minutes') < now()
    returning id, status, attempt_count
  )
  insert into private.evo_control_command_events(command_id, event_type, attempt, details)
  select id,
         case when status = 'dead_letter' then 'dead_lettered'
              when status = 'queued' then 'lease_recovered'
              else 'failed' end,
         attempt_count,
         jsonb_build_object('reason', 'lease_expired', 'worker', 'hosted_controller')
  from expired;

  with next_command as (
    select id
    from private.evo_control_commands
    where status = 'queued'
      and available_at <= now()
      and command = any(controller_commands)
    order by available_at asc, created_at asc
    for update skip locked
    limit 1
  )
  update private.evo_control_commands c
  set status = 'running',
      claimed_at = now(),
      lease_expires_at = now() + interval '2 minutes',
      lease_token = gen_random_uuid(),
      attempt_count = c.attempt_count + 1,
      error = null
  from next_command n
  where c.id = n.id
  returning to_jsonb(c) into claimed;

  if claimed is not null then
    insert into private.evo_control_command_events(command_id, event_type, attempt, details)
    values ((claimed->>'id')::uuid, 'claimed', (claimed->>'attempt_count')::integer,
      jsonb_build_object('worker', 'hosted_controller', 'lease_fenced', true));
  end if;
  return claimed;
end;
$function$;

create or replace function public.evo_heartbeat_command(p_id uuid, p_lease_token uuid)
returns boolean
language plpgsql
security definer
set search_path = pg_catalog, private
as $fence$
declare
  changed integer;
begin
  if p_id is null or p_lease_token is null then return false; end if;
  update private.evo_control_commands
  set lease_expires_at = now() + interval '2 minutes'
  where id = p_id
    and status = 'running'
    and lease_token = p_lease_token
    and lease_expires_at > now();
  get diagnostics changed = row_count;
  if changed <> 1 then return false; end if;

  insert into private.evo_control_command_events(command_id, event_type, attempt, details)
  select id, 'lease_heartbeat', attempt_count,
    jsonb_build_object('lease_seconds', 120, 'worker', 'fenced_controller')
  from private.evo_control_commands
  where id = p_id and lease_token = p_lease_token;
  return true;
end;
$fence$;

create or replace function public.evo_complete_command(
  p_id uuid,
  p_lease_token uuid,
  p_result jsonb,
  p_error text,
  p_retryable boolean
)
returns boolean
language plpgsql
security definer
set search_path = pg_catalog, private
as $fence$
declare
  command_name text;
  attempts integer;
  attempt_limit integer;
  safe_retry boolean;
  next_status text;
  changed integer;
  retry_delay integer;
begin
  if p_id is null or p_lease_token is null then return false; end if;

  select command, attempt_count, max_attempts
    into command_name, attempts, attempt_limit
  from private.evo_control_commands
  where id = p_id
    and status = 'running'
    and lease_token = p_lease_token
    and lease_expires_at > now()
  for update;

  if not found then return false; end if;

  safe_retry := command_name = any(array[
    'status','inspect','github_status','github_repositories',
    'github_issues','github_pulls','github_workflows'
  ]::text[]);

  if p_error is null then
    next_status := 'completed';
    update private.evo_control_commands
    set status = next_status, result = coalesce(p_result, '{}'::jsonb),
        error = null, completed_at = now(), lease_expires_at = null, lease_token = null
    where id = p_id and status = 'running' and lease_token = p_lease_token
      and lease_expires_at > now();
    get diagnostics changed = row_count;
    if changed <> 1 then return false; end if;
    insert into private.evo_control_command_events(command_id,event_type,attempt,details)
    values (p_id,'completed',attempts,jsonb_build_object('lease_fenced', true));
  elsif p_retryable and safe_retry and attempts < attempt_limit then
    retry_delay := least(300, 5 * power(2, greatest(attempts - 1, 0))::integer);
    update private.evo_control_commands
    set status = 'queued', result = null, error = left(p_error, 500),
        available_at = now() + make_interval(secs => retry_delay),
        completed_at = null, lease_expires_at = null, lease_token = null
    where id = p_id and status = 'running' and lease_token = p_lease_token
      and lease_expires_at > now();
    get diagnostics changed = row_count;
    if changed <> 1 then return false; end if;
    insert into private.evo_control_command_events(command_id,event_type,attempt,details)
    values (p_id,'retry_scheduled',attempts,jsonb_build_object('delay_seconds',retry_delay,'lease_fenced',true));
  else
    next_status := case when p_retryable and safe_retry and attempts >= attempt_limit then 'dead_letter' else 'failed' end;
    update private.evo_control_commands
    set status = next_status, result = null, error = left(p_error, 500),
        completed_at = now(), lease_expires_at = null, lease_token = null,
        dead_lettered_at = case when next_status = 'dead_letter' then now() else null end
    where id = p_id and status = 'running' and lease_token = p_lease_token
      and lease_expires_at > now();
    get diagnostics changed = row_count;
    if changed <> 1 then return false; end if;
    insert into private.evo_control_command_events(command_id,event_type,attempt,details)
    values (p_id,
      case when next_status = 'dead_letter' then 'dead_lettered' else 'failed' end,
      attempts,jsonb_build_object('retryable',p_retryable,'safe_retry',safe_retry,'lease_fenced',true));
  end if;

  return true;
end;
$fence$;

-- The old ID-only signatures are intentionally disabled for every role,
-- including service_role. Only the lease-token signatures can mutate a claim.
revoke all on function public.evo_heartbeat_command(uuid) from public, anon, authenticated, service_role;
revoke all on function public.evo_complete_command(uuid, jsonb, text, boolean) from public, anon, authenticated, service_role;
revoke all on function public.evo_complete_command(uuid, jsonb, text) from public, anon, authenticated, service_role;
revoke all on function public.evo_heartbeat_command(uuid, uuid) from public, anon, authenticated;
revoke all on function public.evo_complete_command(uuid, uuid, jsonb, text, boolean) from public, anon, authenticated;
revoke all on function public.evo_claim_command() from public, anon, authenticated;
revoke all on function public.evo_claim_controller_command() from public, anon, authenticated;
grant execute on function public.evo_heartbeat_command(uuid, uuid) to service_role;
grant execute on function public.evo_complete_command(uuid, uuid, jsonb, text, boolean) to service_role;
grant execute on function public.evo_claim_command() to service_role;
grant execute on function public.evo_claim_controller_command() to service_role;

comment on column private.evo_control_commands.lease_token is
  'Opaque per-claim fencing token. Only the worker holding this token may heartbeat or complete the active command.';
comment on function public.evo_heartbeat_command(uuid, uuid) is
  'Extends only the still-live command lease identified by both command ID and exact per-claim fencing token.';
comment on function public.evo_complete_command(uuid, uuid, jsonb, text, boolean) is
  'Completes or fails only the still-live command lease identified by both command ID and exact per-claim fencing token.';
