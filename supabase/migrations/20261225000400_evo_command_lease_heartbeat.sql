-- Extend active E.V.O. command leases while a bounded hosted task is running.
-- Expired leases cannot be resurrected; only the service-role worker can heartbeat.

alter table private.evo_control_command_events
  drop constraint if exists evo_control_command_events_event_type_check;

alter table private.evo_control_command_events
  add constraint evo_control_command_events_event_type_check
  check (event_type in (
    'claimed','completed','retry_scheduled','failed','dead_lettered',
    'lease_recovered','lease_heartbeat'
  ));

create or replace function public.evo_heartbeat_command(p_id uuid)
returns boolean
language plpgsql
security definer
set search_path = pg_catalog, private
as $$
declare
  changed integer;
begin
  if p_id is null then
    return false;
  end if;

  update private.evo_control_commands
  set lease_expires_at = now() + interval '2 minutes'
  where id = p_id
    and status = 'running'
    and lease_expires_at > now();

  get diagnostics changed = row_count;
  if changed <> 1 then
    return false;
  end if;

  insert into private.evo_control_command_events(command_id, event_type, attempt, details)
  select id, 'lease_heartbeat', attempt_count,
    jsonb_build_object('lease_seconds', 120, 'worker', 'hosted_controller')
  from private.evo_control_commands
  where id = p_id;

  return true;
end;
$$;

revoke all on function public.evo_heartbeat_command(uuid) from public, anon, authenticated;
grant execute on function public.evo_heartbeat_command(uuid) to service_role;

comment on function public.evo_heartbeat_command(uuid) is
  'Extends a still-live E.V.O. command lease by two minutes and records an audit event; cannot resurrect an expired or completed lease.';
