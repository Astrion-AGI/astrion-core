-- Expand the hosted controller from Codespaces lifecycle polling to the
-- independent, ephemeral E.V.O. agent command lane. Workspace filesystem and
-- test commands remain exclusive to the Codespace worker.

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
  hosted_commands text[] := array[
    'status','inspect','github_status','github_repositories','github_issues',
    'github_pulls','github_workflows','navigate','plan','prepare','execute',
    'code_generate','code_repair','engineering_task_create','engineering_task_get','engineering_task_read',
    'engineering_task_transition','engineering_task_attach','engineering_task_approve'
  ]::text[];
  retryable_reads text[] := array[
    'status','inspect','github_status','github_repositories',
    'github_issues','github_pulls','github_workflows'
  ]::text[];
begin
  -- Recover only workspace-agent leases. Hosted commands and lifecycle leases
  -- belong to the hosted controller and are recovered by its claim function.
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
      and command <> all(lifecycle_commands || hosted_commands)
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
      and command <> all(lifecycle_commands || hosted_commands)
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
  controller_commands text[] := array[
    'codespaces_status','codespaces_start','codespaces_stop','codespaces_restart',
    'status','inspect','github_status','github_repositories','github_issues',
    'github_pulls','github_workflows','navigate','plan','prepare','execute',
    'code_generate','code_repair','engineering_task_create','engineering_task_get','engineering_task_read',
    'engineering_task_transition','engineering_task_attach','engineering_task_approve'
  ]::text[];
  retryable_reads text[] := array[
    'status','inspect','github_status','github_repositories',
    'github_issues','github_pulls','github_workflows','codespaces_status'
  ]::text[];
begin
  -- Recover only hosted-controller leases. Only idempotent reads are retried.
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

-- Only workspace filesystem/test commands need a Codespace wake-up. Hosted
-- browser, planning, proposal and engineering-record commands run independently.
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
  hosted_commands text[] := array[
    'code_generate','code_repair','engineering_task_create','engineering_task_get','engineering_task_read',
    'engineering_task_transition','engineering_task_attach','engineering_task_approve'
  ]::text[];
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
    'engineering_task_create','engineering_task_get','engineering_task_read','engineering_task_transition',
    'engineering_task_attach','engineering_task_approve'
  ]::text[]) then
    raise exception 'Unsupported workspace command.' using errcode = '22023';
  end if;
  if p_payload is null or jsonb_typeof(p_payload) <> 'object' or octet_length(p_payload::text) > 2000000 then
    raise exception 'Workspace command payload is invalid or too large.' using errcode = '22023';
  end if;
  if p_command in ('codespaces_status','codespaces_start','codespaces_stop','codespaces_restart')
     and p_payload <> '{}'::jsonb then
    raise exception 'Codespaces lifecycle commands accept no caller-supplied payload.' using errcode = '22023';
  end if;

  if p_command not in ('codespaces_status','codespaces_start','codespaces_stop','codespaces_restart')
     and p_command <> all(hosted_commands)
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
grant execute on function public.evo_claim_command() to service_role;
grant execute on function public.evo_claim_controller_command() to service_role;

comment on function public.evo_claim_controller_command() is
  'Service-role-only hosted E.V.O. agent lane. Claims browser, planning, read-only GitHub, pinned engineering source reads, code proposal, engineering task and Codespaces lifecycle commands; never claims Codespace workspace filesystem/test commands.';
comment on function public.evo_claim_command() is
  'Service-role-only Codespace worker lane. Claims workspace filesystem and test commands only; hosted-agent commands and Codespaces lifecycle commands are isolated.';
