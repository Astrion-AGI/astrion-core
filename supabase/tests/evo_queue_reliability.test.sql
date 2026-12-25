-- Transactional integration tests for the E.V.O. queue reliability migration.
-- Run after all supabase/migrations/*.sql have been applied to an isolated PostgreSQL test DB.
begin;

do $$
declare
  v_id uuid;
  v_claim jsonb;
  v_status text;
  v_attempts integer;
  v_event_count integer;
begin
  -- Hosted read-only commands are isolated from the Codespace workspace lane.
  insert into private.evo_control_commands(command, payload)
  values ('github_issues', '{}'::jsonb)
  returning id into v_id;

  v_claim := public.evo_claim_command();
  if v_claim is not null then
    raise exception 'Codespace worker claimed a hosted-agent command.';
  end if;
  v_claim := public.evo_claim_controller_command();
  if v_claim is null or (v_claim->>'id')::uuid <> v_id or (v_claim->>'attempt_count')::integer <> 1 then
    raise exception 'Hosted read-only command was not claimed with attempt 1.';
  end if;

  if not public.evo_complete_command(v_id, null, 'HTTP 503', true) then
    raise exception 'Transient read-only failure was not recorded.';
  end if;

  select status, attempt_count into v_status, v_attempts
  from private.evo_control_commands where id = v_id;
  if v_status <> 'queued' or v_attempts <> 1 then
    raise exception 'Transient read-only command was not returned to queued state.';
  end if;

  update private.evo_control_commands
  set available_at = now() - interval '1 second'
  where id = v_id;

  v_claim := public.evo_claim_controller_command();
  if v_claim is null or (v_claim->>'id')::uuid <> v_id or (v_claim->>'attempt_count')::integer <> 2 then
    raise exception 'Read-only retry did not increment attempt count.';
  end if;

  if not public.evo_complete_command(v_id, '{"ok":true}'::jsonb, null, false) then
    raise exception 'Read-only retry could not complete.';
  end if;

  select status into v_status from private.evo_control_commands where id = v_id;
  if v_status <> 'completed' then
    raise exception 'Successful retry did not complete the command.';
  end if;

  -- Even a transient error must never automatically replay an execute command.
  insert into private.evo_control_commands(command, payload)
  values ('execute', '{"approvalId":"aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa"}'::jsonb)
  returning id into v_id;

  RAISE NOTICE 'execute row before claim: %', (SELECT to_jsonb(c) FROM private.evo_control_commands c WHERE c.id = v_id);
  v_claim := public.evo_claim_command();
  RAISE NOTICE 'Codespace claim result for execute test: %', v_claim;
  if v_claim is null or (v_claim->>'id')::uuid <> v_id then
    raise exception 'Codespace worker did not claim execute command for fail-closed test. Actual claim: %', coalesce(v_claim::text, 'NULL');
  end if;

  perform public.evo_complete_command(v_id, null, 'temporary transport error', true);
  select status into v_status from private.evo_control_commands where id = v_id;
  if v_status <> 'failed' then
    raise exception 'Execute command was incorrectly retried.';
  end if;

  -- Expired read-only leases are recovered with a delay and an audit event.
  insert into private.evo_control_commands(command, payload)
  values ('github_status', '{}'::jsonb)
  returning id into v_id;

  v_claim := public.evo_claim_controller_command();
  if (v_claim->>'id')::uuid <> v_id then
    raise exception 'Read-only lease test command was not claimed.';
  end if;

  update private.evo_control_commands
  set claimed_at = now() - interval '3 minutes',
      lease_expires_at = now() - interval '3 minutes'
  where id = v_id;

  perform public.evo_claim_controller_command();
  select status, attempt_count into v_status, v_attempts
  from private.evo_control_commands where id = v_id;
  if v_status <> 'queued' or v_attempts <> 1 then
    raise exception 'Expired read-only lease was not safely requeued.';
  end if;

  select count(*) into v_event_count
  from private.evo_control_command_events
  where command_id = v_id and event_type = 'lease_recovered';
  if v_event_count <> 1 then
    raise exception 'Read-only lease recovery audit event is missing.';
  end if;

  -- Finish the deliberately delayed row so it cannot block the next test command.
  update private.evo_control_commands
  set status = 'completed', completed_at = now()
  where id = v_id;

  -- An expired execute lease fails closed; it is never replayed.
  insert into private.evo_control_commands(command, payload)
  values ('execute', '{"approvalId":"bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb"}'::jsonb)
  returning id into v_id;

  v_claim := public.evo_claim_command();
  if (v_claim->>'id')::uuid <> v_id then
    raise exception 'Expired Codespace execute test command was not claimed.';
  end if;

  update private.evo_control_commands
  set claimed_at = now() - interval '3 minutes',
      lease_expires_at = now() - interval '3 minutes'
  where id = v_id;

  perform public.evo_claim_command();
  select status into v_status from private.evo_control_commands where id = v_id;
  if v_status <> 'failed' then
    raise exception 'Expired Codespace execute command was incorrectly requeued.';
  end if;

  -- Exhausting the bounded attempt budget dead-letters an expired hosted read command.
  insert into private.evo_control_commands(command, payload, attempt_count)
  values ('github_repositories', '{}'::jsonb, 2)
  returning id into v_id;

  v_claim := public.evo_claim_controller_command();
  if v_claim is null or (v_claim->>'id')::uuid <> v_id or (v_claim->>'attempt_count')::integer <> 3 then
    raise exception 'Final permitted attempt was not claimed.';
  end if;

  update private.evo_control_commands
  set claimed_at = now() - interval '3 minutes',
      lease_expires_at = now() - interval '3 minutes'
  where id = v_id;

  perform public.evo_claim_controller_command();
  select status into v_status from private.evo_control_commands where id = v_id;
  if v_status <> 'dead_letter' then
    raise exception 'Exhausted command was not moved to dead_letter.';
  end if;

  -- Workspace filesystem commands remain exclusive to the Codespace worker.
  insert into private.evo_control_commands(command, payload)
  values ('workspace_status', '{}'::jsonb)
  returning id into v_id;

  v_claim := public.evo_claim_controller_command();
  if v_claim is not null then
    raise exception 'Hosted controller claimed a Codespace workspace command.';
  end if;
  v_claim := public.evo_claim_command();
  if v_claim is null or (v_claim->>'id')::uuid <> v_id then
    raise exception 'Codespace worker did not claim its workspace command.';
  end if;
  perform public.evo_complete_command(v_id, '{"clean":true}'::jsonb, null, false);

  -- A live hosted lease can be extended, but an expired lease cannot be resurrected.
  insert into private.evo_control_commands(command, payload)
  values ('github_status', '{}'::jsonb)
  returning id into v_id;

  v_claim := public.evo_claim_controller_command();
  if v_claim is null or (v_claim->>'id')::uuid <> v_id then
    raise exception 'Hosted heartbeat test command was not claimed.';
  end if;

  update private.evo_control_commands
  set lease_expires_at = now() + interval '30 seconds'
  where id = v_id;

  if not public.evo_heartbeat_command(v_id) then
    raise exception 'A live hosted command lease could not be extended.';
  end if;

  if (select lease_expires_at <= now() + interval '100 seconds'
      from private.evo_control_commands where id = v_id) then
    raise exception 'Heartbeat did not extend the lease by the required safety window.';
  end if;

  select count(*) into v_event_count
  from private.evo_control_command_events
  where command_id = v_id and event_type = 'lease_heartbeat';
  if v_event_count <> 1 then
    raise exception 'Lease heartbeat audit event is missing.';
  end if;

  update private.evo_control_commands
  set lease_expires_at = now() - interval '1 second'
  where id = v_id;

  if public.evo_heartbeat_command(v_id) then
    raise exception 'An expired lease was incorrectly resurrected.';
  end if;

  update private.evo_control_commands
  set status = 'completed', completed_at = now(), lease_expires_at = null
  where id = v_id;

  if has_function_privilege('anon', 'public.evo_claim_command()', 'EXECUTE')
     or has_function_privilege('authenticated', 'public.evo_claim_command()', 'EXECUTE')
     or not has_function_privilege('service_role', 'public.evo_claim_command()', 'EXECUTE')
     or has_function_privilege('anon', 'public.evo_claim_controller_command()', 'EXECUTE')
     or has_function_privilege('authenticated', 'public.evo_claim_controller_command()', 'EXECUTE')
     or not has_function_privilege('service_role', 'public.evo_claim_controller_command()', 'EXECUTE')
     or has_function_privilege('anon', 'public.evo_heartbeat_command(uuid)', 'EXECUTE')
     or has_function_privilege('authenticated', 'public.evo_heartbeat_command(uuid)', 'EXECUTE')
     or not has_function_privilege('service_role', 'public.evo_heartbeat_command(uuid)', 'EXECUTE') then
    raise exception 'Queue claim function ACL is not service-role-only.';
  end if;

  if has_table_privilege('anon', 'private.evo_control_command_events', 'SELECT')
     or has_table_privilege('authenticated', 'private.evo_control_command_events', 'SELECT') then
    raise exception 'Queue audit events are exposed to client roles.';
  end if;
end;
$$;

rollback;
