-- Separate the hosted Codespaces controller from the worker inside the Codespace.
-- The hosted controller may claim lifecycle commands only; the Codespace agent
-- remains the only worker allowed to claim workspace, coding and browser tasks.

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
  retryable_reads text[] := array[
    'status','inspect','github_status','github_repositories',
    'github_issues','github_pulls','github_workflows'
  ]::text[];
begin
  -- Recover only Codespace-agent leases. The hosted controller owns lifecycle leases.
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
        dead_lettered_at = case when attempt_count >= max_attempts then now() else null end,
        error = left(case
          when attempt_count >= max_attempts then 'Worker lease expired; retry budget exhausted.'
          when command = any(retryable_reads) then 'Worker lease expired; read-only command queued for retry.'
          else 'Worker lease expired; command was not replayed automatically.'
        end, 500),
        completed_at = case
          when attempt_count >= max_attempts or command <> all(retryable_reads) then now()
          else null
        end
    where status = 'running'
      and command <> all(lifecycle_commands)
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
      and command <> all(lifecycle_commands)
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
    values ((claimed->>'id')::uuid, 'claimed', (claimed->>'attempt_count')::integer,
      jsonb_build_object('worker', 'codespace'));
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
  lifecycle_commands text[] := array[
    'codespaces_status','codespaces_start','codespaces_stop','codespaces_restart'
  ]::text[];
begin
  -- Controller leases are isolated from the Codespace-agent queue.
  with expired as (
    update private.evo_control_commands
    set status = case
          when attempt_count >= max_attempts then 'dead_letter'
          when command = 'codespaces_status' then 'queued'
          else 'failed'
        end,
        available_at = case
          when attempt_count < max_attempts and command = 'codespaces_status'
          then now() + make_interval(secs => least(300, 5 * power(2, greatest(attempt_count - 1, 0))::integer))
          else available_at
        end,
        lease_expires_at = null,
        dead_lettered_at = case when attempt_count >= max_attempts then now() else null end,
        error = left(case
          when attempt_count >= max_attempts then 'Controller lease expired; retry budget exhausted.'
          when command = 'codespaces_status' then 'Controller lease expired; read-only status command queued for retry.'
          else 'Controller lease expired; lifecycle command was not replayed automatically.'
        end, 500),
        completed_at = case
          when attempt_count >= max_attempts or command <> 'codespaces_status' then now()
          else null
        end
    where status = 'running'
      and command = any(lifecycle_commands)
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
      and command = any(lifecycle_commands)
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
    values ((claimed->>'id')::uuid, 'claimed', (claimed->>'attempt_count')::integer,
      jsonb_build_object('worker', 'hosted_controller'));
  end if;

  return claimed;
end;
$function$;

-- Only idempotent Codespaces status checks may be automatically retried.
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
as $function$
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
    'github_issues','github_pulls','github_workflows','codespaces_status'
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
$function$;

-- Preserve the previous three-argument RPC for older clients; it never retries.
create or replace function public.evo_complete_command(
  p_id uuid,
  p_result jsonb default null,
  p_error text default null
)
returns boolean
language sql
security definer
set search_path = pg_catalog, public
as $function$
  select public.evo_complete_command(p_id, p_result, p_error, false);
$function$;

-- Every authenticated workspace task first asks the hosted controller to wake
-- the Codespace. The local agent cannot claim this lifecycle command.
create or replace function public.evo_enqueue_workspace_command(
  p_command text,
  p_payload jsonb default '{}'::jsonb
)
returns uuid
language plpgsql
security definer
set search_path = pg_catalog, public, private
as $function$
declare
  caller uuid := auth.uid();
  new_id uuid;
begin
  if caller is null then
    raise exception 'Authentication required.' using errcode = '42501';
  end if;
  if not exists (select 1 from public.memberships where user_id = caller and role = 'owner') then
    raise exception 'An ASTRION workspace membership is required.' using errcode = '42501';
  end if;
  if p_command <> all(array[
    'workspace_status','workspace_read','workspace_apply','workspace_test',
    'code_generate','code_repair',
    'codespaces_status','codespaces_start','codespaces_stop','codespaces_restart',
    'engineering_task_create','engineering_task_get','engineering_task_transition','engineering_task_attach','engineering_task_approve'
  ]::text[]) then
    raise exception 'Unsupported workspace command.' using errcode = '22023';
  end if;
  if p_payload is null or jsonb_typeof(p_payload) <> 'object' or octet_length(p_payload::text) > 2000000 then
    raise exception 'Workspace command payload is invalid or too large.' using errcode = '22023';
  end if;
  if p_command in ('codespaces_status','codespaces_start','codespaces_stop','codespaces_restart') and p_payload <> '{}'::jsonb then
    raise exception 'Codespaces lifecycle commands accept no caller-supplied payload.' using errcode = '22023';
  end if;

  if p_command not in ('codespaces_status','codespaces_start','codespaces_stop','codespaces_restart')
     and not exists (
       select 1 from private.evo_control_commands
       where requested_by = caller
         and command = 'codespaces_start'
         and status in ('queued','running')
     ) then
    insert into private.evo_control_commands(command, payload, requested_by)
    values ('codespaces_start', '{}'::jsonb, caller);
  end if;

  insert into private.evo_control_commands(command, payload, requested_by)
  values (p_command, p_payload, caller)
  returning id into new_id;
  return new_id;
end;
$function$;

revoke all on function public.evo_claim_command() from public, anon, authenticated;
revoke all on function public.evo_claim_controller_command() from public, anon, authenticated;
revoke all on function public.evo_complete_command(uuid, jsonb, text, boolean) from public, anon, authenticated;
revoke all on function public.evo_complete_command(uuid, jsonb, text) from public, anon, authenticated;
revoke all on function public.evo_enqueue_workspace_command(text, jsonb) from public, anon;
grant execute on function public.evo_claim_command() to service_role;
grant execute on function public.evo_claim_controller_command() to service_role;
grant execute on function public.evo_complete_command(uuid, jsonb, text, boolean) to service_role;
grant execute on function public.evo_complete_command(uuid, jsonb, text) to service_role;
grant execute on function public.evo_enqueue_workspace_command(text, jsonb) to authenticated;

comment on function public.evo_claim_controller_command() is
  'Service-role-only hosted controller claim function. Claims only Codespaces lifecycle commands and never consumes workspace tasks.';
comment on function public.evo_enqueue_workspace_command(text, jsonb) is
  'Authenticated owner enqueue for E.V.O. workspace tasks; queues a hosted Codespaces start request first so a stopped Codespace can wake its local worker.';
