-- E.V.O. supervised Codespace workspace operations.
-- Authenticated workspace members can enqueue only bounded workspace commands.
-- The Codespaces worker remains service-role-only and executes a fixed command allowlist.
alter table private.evo_control_commands
  add column if not exists requested_by uuid references auth.users(id) on delete set null;

alter table private.evo_control_commands
  drop constraint if exists evo_control_commands_command_check;
alter table private.evo_control_commands
  add constraint evo_control_commands_command_check
  check (command = any (array[
    'start','status','stop','navigate','inspect','plan','prepare','execute',
    'github_status','github_repositories','github_issues','github_pulls','github_workflows',
    'workspace_status','workspace_read','workspace_apply','workspace_test'
  ]::text[]));

alter table private.evo_control_commands
  drop constraint if exists evo_control_commands_payload_check;
alter table private.evo_control_commands
  add constraint evo_control_commands_payload_check
  check (jsonb_typeof(payload) = 'object' and octet_length(payload::text) <= 1100000);

create or replace function public.evo_enqueue_workspace_command(
  p_command text,
  p_payload jsonb default '{}'::jsonb
)
returns uuid
language plpgsql
security definer
set search_path = pg_catalog, public, private
as $$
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
  if p_command <> all(array['workspace_status','workspace_read','workspace_apply','workspace_test']::text[]) then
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
$$;

create or replace function public.evo_get_workspace_command(p_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, private
as $$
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
    and command = any(array['workspace_status','workspace_read','workspace_apply','workspace_test']::text[]);
  return command_row;
end;
$$;

revoke all on function public.evo_enqueue_workspace_command(text, jsonb) from public, anon;
revoke all on function public.evo_get_workspace_command(uuid) from public, anon;
grant execute on function public.evo_enqueue_workspace_command(text, jsonb) to authenticated;
grant execute on function public.evo_get_workspace_command(uuid) to authenticated;

comment on function public.evo_enqueue_workspace_command(text, jsonb) is
  'Authenticated ASTRION workspace members may enqueue only allowlisted E.V.O. Codespace workspace commands; code writes require exact expiring task approval.';
