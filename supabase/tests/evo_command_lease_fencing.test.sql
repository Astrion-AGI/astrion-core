-- Verify that only the exact active command claim can renew or complete a command.
begin;

do $$
declare
  v_id uuid;
  v_first jsonb;
  v_second jsonb;
  v_first_token uuid;
  v_second_token uuid;
  v_status text;
  v_live_token uuid;
begin
  insert into private.evo_control_commands(command, payload)
  values ('github_issues', '{}'::jsonb)
  returning id into v_id;

  v_first := public.evo_claim_controller_command();
  if v_first is null or (v_first->>'id')::uuid <> v_id then
    raise exception 'Initial controller claim failed.';
  end if;
  v_first_token := (v_first->>'lease_token')::uuid;
  if v_first_token is null then raise exception 'Initial claim did not return a fencing token.'; end if;

  update private.evo_control_commands
  set lease_expires_at = now() - interval '1 second'
  where id = v_id;

  -- Recovery requeues the read; make it immediately eligible for the second worker.
  perform public.evo_claim_controller_command();
  update private.evo_control_commands
  set available_at = now()
  where id = v_id and status = 'queued';

  v_second := public.evo_claim_controller_command();
  if v_second is null or (v_second->>'id')::uuid <> v_id then
    raise exception 'Expired command was not reclaimed by the second worker.';
  end if;
  v_second_token := (v_second->>'lease_token')::uuid;
  if v_second_token is null or v_second_token = v_first_token then
    raise exception 'Reclaimed command did not receive a fresh fencing token.';
  end if;

  if public.evo_heartbeat_command(v_id, v_first_token) then
    raise exception 'Stale worker renewed a command owned by a newer claim.';
  end if;
  if public.evo_complete_command(v_id, v_first_token, '{"stale":true}'::jsonb, null, false) then
    raise exception 'Stale worker completed a command owned by a newer claim.';
  end if;

  select status, lease_token into v_status, v_live_token
  from private.evo_control_commands where id = v_id;
  if v_status <> 'running' or v_live_token <> v_second_token then
    raise exception 'Stale worker changed the active command state or token.';
  end if;

  if not public.evo_heartbeat_command(v_id, v_second_token) then
    raise exception 'Current worker could not renew its own command lease.';
  end if;
  if not public.evo_complete_command(v_id, v_second_token, '{"ok":true}'::jsonb, null, false) then
    raise exception 'Current worker could not complete its own command lease.';
  end if;

  select status, lease_token into v_status, v_live_token
  from private.evo_control_commands where id = v_id;
  if v_status <> 'completed' or v_live_token is not null then
    raise exception 'Successful completion did not clear the active lease token.';
  end if;

  if has_function_privilege('service_role', 'public.evo_heartbeat_command(uuid)', 'EXECUTE')
     or has_function_privilege('service_role', 'public.evo_complete_command(uuid, jsonb, text, boolean)', 'EXECUTE')
     or has_function_privilege('service_role', 'public.evo_complete_command(uuid, jsonb, text)', 'EXECUTE')
     or not has_function_privilege('service_role', 'public.evo_heartbeat_command(uuid, uuid)', 'EXECUTE')
     or not has_function_privilege('service_role', 'public.evo_complete_command(uuid, uuid, jsonb, text, boolean)', 'EXECUTE') then
    raise exception 'ID-only command mutations remain available or fenced RPC ACL is incorrect.';
  end if;
end;
$$;


do $owner_requeue_lane$
declare
  v_id uuid;
  v_claim jsonb;
  v_status text;
begin
  insert into private.evo_control_commands(command, payload)
  values (
    'engineering_task_requeue',
    '{"taskId":"task-owner-requeue-01","reason":"Owner verified the free provider configuration."}'::jsonb
  )
  returning id into v_id;

  if public.evo_claim_command() is not null then
    raise exception 'Codespace worker must not claim owner requeue commands.';
  end if;

  v_claim := public.evo_claim_controller_command();
  if v_claim is null or (v_claim->>'id')::uuid <> v_id then
    raise exception 'Hosted controller did not claim the owner requeue command.';
  end if;
  if v_claim->>'command' <> 'engineering_task_requeue' then
    raise exception 'Hosted controller claimed the wrong command type.';
  end if;

  update private.evo_control_commands
  set lease_expires_at = now() - interval '1 second'
  where id = v_id;
  perform public.evo_claim_controller_command();

  select status into v_status
  from private.evo_control_commands where id = v_id;
  if v_status <> 'failed' then
    raise exception 'Non-idempotent owner requeue command must fail closed after an expired lease, got %.', v_status;
  end if;
end;
$owner_requeue_lane$;

rollback;
