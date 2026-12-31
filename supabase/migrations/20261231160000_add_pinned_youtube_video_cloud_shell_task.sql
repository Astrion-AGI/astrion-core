-- Add one narrowly scoped, owner-queued YouTube video research task.
-- The target is pinned in worker code; callers cannot supply arbitrary URLs.
alter table private.evo_cloud_shell_tasks
  drop constraint if exists evo_cloud_shell_tasks_task_id_check;
alter table private.evo_cloud_shell_tasks
  add constraint evo_cloud_shell_tasks_task_id_check
  check (task_id = any(array[
    'inspect','recovery_check','browser_agent_tests','full_replica_transfer',
    'twitch_vod_research_2973127974','youtube_video_research_ZieW_OSkuiQ'
  ]::text[]));

create or replace function public.evo_cloud_shell_enqueue_task(p_device_id uuid, p_task_id text)
returns uuid
language plpgsql
security definer
set search_path = ''
as $function$
declare caller uuid := auth.uid(); new_id uuid;
begin
  if caller is null or not exists(
    select 1 from public.memberships where user_id = caller and role = 'owner'
  ) then
    raise exception 'ASTRION workspace owner membership is required.' using errcode = '42501';
  end if;
  if p_task_id is null or p_task_id <> all(array[
    'inspect','recovery_check','browser_agent_tests','full_replica_transfer',
    'twitch_vod_research_2973127974','youtube_video_research_ZieW_OSkuiQ'
  ]::text[]) then
    raise exception 'Unsupported Cloud Shell task.' using errcode = '22023';
  end if;
  if not exists(select 1 from private.evo_cloud_shell_devices
    where id = p_device_id and owner_id = caller and revoked_at is null and token_expires_at > now()) then
    raise exception 'An active paired Cloud Shell device is required.' using errcode = '42501';
  end if;
  insert into private.evo_cloud_shell_tasks(owner_id, device_id, task_id)
  values(caller, p_device_id, p_task_id) returning id into new_id;
  insert into private.evo_cloud_shell_task_events(task_id, device_id, event_type, details)
  values(new_id, p_device_id, 'queued', jsonb_build_object('task_id', p_task_id));
  return new_id;
end;
$function$;

revoke all on function public.evo_cloud_shell_enqueue_task(uuid, text) from public, anon;
grant execute on function public.evo_cloud_shell_enqueue_task(uuid, text) to authenticated;
