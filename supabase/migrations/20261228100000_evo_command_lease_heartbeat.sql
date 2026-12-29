-- Keep E.V.O. command leases alive during bounded long-running work.
-- The worker renews every 30 seconds; expired leases retain existing retry/fail-closed rules.

alter table private.evo_control_command_events
  drop constraint if exists evo_control_command_events_event_type_check;

alter table private.evo_control_command_events
  add constraint evo_control_command_events_event_type_check
  check (event_type = any (array[
    'claimed','completed','retry_scheduled','failed','dead_lettered',
    'lease_recovered','lease_heartbeat'
  ]::text[]));

create or replace function public.evo_heartbeat_command(p_id uuid)
returns boolean
language plpgsql
security definer
set search_path = pg_catalog, private
as $function$
declare
  changed integer;
begin
  if coalesce(auth.role(), '') <> 'service_role' then
    raise exception 'service role required' using errcode = '42501';
  end if;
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
    jsonb_build_object('lease_seconds', 120)
  from private.evo_control_commands
  where id = p_id;

  return true;
end;
$function$;

revoke all on function public.evo_heartbeat_command(uuid) from public, anon, authenticated;
grant execute on function public.evo_heartbeat_command(uuid) to service_role;
