-- Renewable, token-fenced leases for long-running owner-queued Cloud Shell tasks.
-- A renewal never revives an expired lease and cannot be used by a revoked device.

alter table private.evo_cloud_shell_task_events
  drop constraint if exists evo_cloud_shell_task_events_event_type_check;
alter table private.evo_cloud_shell_task_events
  add constraint evo_cloud_shell_task_events_event_type_check
  check (event_type = any(array[
    'queued','claimed','lease_renewed','completed','failed','lease_expired','device_revoked'
  ]::text[]));

create or replace function public.evo_cloud_shell_renew_task_lease(
  p_device_token text, p_task_id uuid, p_lease_token uuid
)
returns boolean
language plpgsql
security definer
set search_path = ''
as $function$
declare
  device_row private.evo_cloud_shell_devices%rowtype;
  changed integer;
begin
  if p_device_token is null or p_device_token !~ '^[a-f0-9]{64}$'
    or p_task_id is null or p_lease_token is null then
    return false;
  end if;

  select * into device_row
  from private.evo_cloud_shell_devices
  where token_hash = private.evo_cloud_shell_hash(p_device_token)
    and revoked_at is null and token_expires_at > now()
  for update;
  if not found then return false; end if;

  update private.evo_cloud_shell_tasks t
  set lease_expires_at = now() + interval '6 minutes'
  where t.id = p_task_id
    and t.device_id = device_row.id
    and t.owner_id = device_row.owner_id
    and t.status = 'running'
    and t.lease_token = p_lease_token
    and t.lease_expires_at > now();
  get diagnostics changed = row_count;
  if changed <> 1 then return false; end if;

  update private.evo_cloud_shell_devices
  set last_seen_at = now(), last_status = 'running',
      token_expires_at = now() + interval '30 days'
  where id = device_row.id and revoked_at is null;

  insert into private.evo_cloud_shell_task_events(task_id, device_id, event_type, details)
  values(p_task_id, device_row.id, 'lease_renewed',
    jsonb_build_object('lease_seconds', 360));

  return true;
end;
$function$;

revoke all on function public.evo_cloud_shell_renew_task_lease(text, uuid, uuid) from public;
grant execute on function public.evo_cloud_shell_renew_task_lease(text, uuid, uuid) to anon, authenticated;

comment on function public.evo_cloud_shell_renew_task_lease(text, uuid, uuid) is
  'Renews an active Cloud Shell task lease for six minutes only when the paired device token and current lease token both match; expired and revoked leases cannot be revived.';
