CREATE OR REPLACE FUNCTION public.evo_enqueue_workspace_command(p_command text, p_payload jsonb DEFAULT '{}'::jsonb)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'pg_catalog', 'public', 'private'
AS $function$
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
  if p_command <> all(array['workspace_status','workspace_read','workspace_apply','workspace_test','code_generate','code_repair']::text[]) then
    raise exception 'Unsupported workspace command.' using errcode = '22023';
  end if;
  if p_payload is null or jsonb_typeof(p_payload) <> 'object' or octet_length(p_payload::text) > 1100000 then
    raise exception 'Workspace command payload is invalid or too large.' using errcode = '22023';
  end if;
  insert into private.evo_control_commands(command, payload, requested_by)
  values (p_command, p_payload, caller)
  returning id into new_id;
  return new_id;
end;
$function$;

CREATE OR REPLACE FUNCTION public.evo_get_workspace_command(p_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'pg_catalog', 'private', 'public'
AS $function$
declare
  caller uuid := auth.uid();
  command_row jsonb;
begin
  if caller is null then
    raise exception 'Authentication required.' using errcode = '42501';
  end if;
  select jsonb_build_object(
    'id', id, 'command', command, 'status', status, 'result', result,
    'error', error, 'created_at', created_at, 'completed_at', completed_at
  ) into command_row
  from private.evo_control_commands
  where id = p_id and requested_by = caller
    and exists (select 1 from public.memberships where user_id = caller and role = 'owner')
    and command = any(array['workspace_status','workspace_read','workspace_apply','workspace_test','code_generate','code_repair']::text[]);
  return command_row;
end;
$function$;
