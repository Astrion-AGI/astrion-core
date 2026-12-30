
create or replace function public.evo_claim_controller_command()
returns jsonb
language plpgsql
security definer
set search_path to 'pg_catalog', 'private'
as $function$
declare
  claimed jsonb;
  controller_commands text[] := array[
    'codespaces_status','codespaces_start','codespaces_stop','codespaces_restart',
    'navigate','inspect','plan','prepare','execute','status',
    'github_status','github_repositories','github_issues','github_pulls',
    'github_workflows','github_dispatch_racing_proposal','github_racing_proposal_status',
    'code_generate','code_repair','engineering_task_create','engineering_task_get',
    'engineering_task_transition','engineering_task_attach','engineering_task_coordinate_proposal',
    'engineering_task_approve','video_research'
  ]::text[];
  retryable_reads text[] := array[
    'inspect','status','github_status','github_repositories','github_issues',
    'github_pulls','github_workflows','github_racing_proposal_status','codespaces_status'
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
          then now() + make_interval(secs => least(300,5 * power(2,greatest(attempt_count - 1,0))::integer))
          else available_at
        end,
        lease_expires_at = null,
        dead_lettered_at = case when attempt_count >= max_attempts then now() else null end,
        error = left(case
          when attempt_count >= max_attempts then 'Hosted worker lease expired; retry budget exhausted.'
          when command = any(retryable_reads) then 'Hosted read-only command queued for retry after lease expiry.'
          else 'Hosted worker lease expired; command was not replayed automatically.'
        end,500),
        completed_at = case
          when attempt_count >= max_attempts or command <> all(retryable_reads) then now()
          else null
        end
    where status = 'running'
      and command = any(controller_commands)
      and coalesce(lease_expires_at,claimed_at + interval '2 minutes') < now()
    returning id,status,attempt_count
  )
  insert into private.evo_control_command_events(command_id,event_type,attempt,details)
  select id,
         case when status='dead_letter' then 'dead_lettered'
              when status='queued' then 'lease_recovered'
              else 'failed' end,
         attempt_count,
         jsonb_build_object('reason','lease_expired','worker','hosted_controller')
  from expired;

  with next_command as (
    select id
    from private.evo_control_commands
    where status='queued'
      and available_at <= now()
      and command = any(controller_commands)
    order by available_at asc,created_at asc
    for update skip locked
    limit 1
  )
  update private.evo_control_commands c
  set status='running',
      claimed_at=now(),
      lease_expires_at=now()+interval '2 minutes',
      attempt_count=c.attempt_count+1,
      error=null
  from next_command n
  where c.id=n.id
  returning to_jsonb(c) into claimed;

  if claimed is not null then
    insert into private.evo_control_command_events(command_id,event_type,attempt,details)
    values ((claimed->>'id')::uuid,'claimed',(claimed->>'attempt_count')::integer,
            jsonb_build_object('worker','hosted_controller'));
  end if;
  return claimed;
end;
$function$;
