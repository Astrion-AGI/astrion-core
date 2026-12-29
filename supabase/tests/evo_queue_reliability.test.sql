-- Transactional integration tests for the E.V.O. queue reliability migration.
-- Run after all supabase/migrations/*.sql have been applied to an isolated PostgreSQL test DB.
begin;
INSERT INTO auth.users (
  id, aud, role, email, encrypted_password, email_confirmed_at,
  raw_app_meta_data, raw_user_meta_data, created_at, updated_at
) VALUES (
  '11111111-1111-4111-8111-111111111111','authenticated','authenticated',
  'queue-owner@example.invalid','',now(),'{}'::jsonb,'{}'::jsonb,now(),now()
) ON CONFLICT (id) DO NOTHING;
INSERT INTO public.tenants(id,name,default_language)
VALUES ('33333333-3333-4333-8333-333333333333','ASTRION Queue Reliability','en')
ON CONFLICT (id) DO NOTHING;
INSERT INTO public.memberships(tenant_id,user_id,role)
VALUES ('33333333-3333-4333-8333-333333333333','11111111-1111-4111-8111-111111111111','owner')
ON CONFLICT DO NOTHING;
CREATE OR REPLACE FUNCTION auth.role() RETURNS text
LANGUAGE sql STABLE AS $auth_role$ SELECT nullif(current_setting('request.jwt.claim.role', true), '') $auth_role$;
SELECT set_config('request.jwt.claim.role','service_role',true);

do $$
declare
  v_id uuid;
  v_claim jsonb;
  v_status text;
  v_attempts integer;
  v_event_count integer;
  v_command text;
  v_worker uuid := 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee';
begin
  PERFORM public.evo_record_worker_instance_heartbeat(
    v_worker,'hosted_controller','github_actions','online',
    '["browser.navigate","browser.inspect","web.research","video.research","github.read","engineering.dispatch"]'::jsonb,
    0,1,'{"test":"queue-reliability"}'::jsonb
  );
  -- Hosted read-only commands are isolated from the Codespace workspace lane.
  insert into private.evo_control_commands(command, payload, requested_by)
  values ('github_issues', '{}'::jsonb, '11111111-1111-4111-8111-111111111111')
  returning id into v_id;

  v_claim := public.evo_claim_command();
  if v_claim is not null then
    raise exception 'Codespace worker claimed a hosted-agent command.';
  end if;
  v_claim := public.evo_claim_controller_command(v_worker);
  if v_claim is null or (v_claim->>'id')::uuid <> v_id or (v_claim->>'attempt_count')::integer <> 1 then
    raise exception 'Hosted read-only command was not claimed with attempt 1.';
  end if;

  if not public.evo_complete_controller_command(v_id, v_worker, null, 'HTTP 503', true) then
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

  v_claim := public.evo_claim_controller_command(v_worker);
  if v_claim is null or (v_claim->>'id')::uuid <> v_id or (v_claim->>'attempt_count')::integer <> 2 then
    raise exception 'Read-only retry did not increment attempt count.';
  end if;

  if not public.evo_complete_controller_command(v_id, v_worker, '{"ok":true}'::jsonb, null, false) then
    raise exception 'Read-only retry could not complete.';
  end if;

  select status into v_status from private.evo_control_commands where id = v_id;
  if v_status <> 'completed' then
    raise exception 'Successful retry did not complete the command.';
  end if;

  -- Browser navigation, bounded research and one-use prepare/execute stay in the
  -- hosted lane so their browser profile and approval state share one run.
  for v_command in
    select unnest(array['navigate','inspect','research','video_research','plan','prepare','execute']::text[])
  loop
    insert into private.evo_control_commands(command, payload, requested_by)
    values (v_command,
      case v_command
        when 'navigate' then '{"url":"https://example.com"}'::jsonb
        when 'research' then '{"query":"Compare public Godot vehicle physics research","maxPages":4,"maxTextChars":4000}'::jsonb
        when 'video_research' then '{"query":"Asphalt 8 racing gameplay and car handling","maxVideos":2}'::jsonb
        when 'plan' then '{"goal":"Inspect this public example page."}'::jsonb
        when 'prepare' then '{"action":{"type":"inspect"}}'::jsonb
        when 'execute' then '{"approvalId":"aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa"}'::jsonb
        else '{}'::jsonb
      end, '11111111-1111-4111-8111-111111111111')
    returning id into v_id;

    v_claim := public.evo_claim_command();
    if v_claim is not null then
      raise exception 'Codespace worker claimed a hosted browser command.';
    end if;
    v_claim := public.evo_claim_controller_command(v_worker);
    if v_claim is null or (v_claim->>'id')::uuid <> v_id then
      raise exception 'Hosted controller did not claim a browser command: %.', v_command;
    end if;
    if not public.evo_complete_controller_command(v_id, v_worker, '{"accepted":true}'::jsonb, null, false) then
      raise exception 'Hosted browser command could not be completed: %.', v_command;
    end if;
  end loop;

  -- Even a transient error must never automatically replay an execute command.
  insert into private.evo_control_commands(command, payload, requested_by)
  values ('execute', '{"approvalId":"bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb"}'::jsonb, '11111111-1111-4111-8111-111111111111')
  returning id into v_id;

  v_claim := public.evo_claim_command();
  if v_claim is not null then
    raise exception 'Codespace worker claimed hosted execute command.';
  end if;
  v_claim := public.evo_claim_controller_command(v_worker);
  if v_claim is null or (v_claim->>'id')::uuid <> v_id then
    raise exception 'Hosted controller did not claim execute command for fail-closed test.';
  end if;

  perform public.evo_complete_controller_command(v_id, v_worker, null, 'temporary transport error', true);
  select status into v_status from private.evo_control_commands where id = v_id;
  if v_status <> 'failed' then
    raise exception 'Execute command was incorrectly retried.';
  end if;

  -- Expired read-only leases are recovered with a delay and an audit event.
  insert into private.evo_control_commands(command, payload, requested_by)
  values ('github_status', '{}'::jsonb, '11111111-1111-4111-8111-111111111111')
  returning id into v_id;

  v_claim := public.evo_claim_controller_command(v_worker);
  if (v_claim->>'id')::uuid <> v_id then
    raise exception 'Read-only lease test command was not claimed.';
  end if;

  update private.evo_control_commands
  set claimed_at = now() - interval '3 minutes',
      lease_expires_at = now() - interval '3 minutes'
  where id = v_id;

  perform public.evo_claim_controller_command(v_worker);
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

  -- An expired hosted execute lease fails closed; it is never replayed.
  insert into private.evo_control_commands(command, payload, requested_by)
  values ('execute', '{"approvalId":"cccccccccccccccccccccccccccccccccccc"}'::jsonb, '11111111-1111-4111-8111-111111111111')
  returning id into v_id;

  v_claim := public.evo_claim_controller_command(v_worker);
  if (v_claim->>'id')::uuid <> v_id then
    raise exception 'Expired hosted execute test command was not claimed.';
  end if;

  update private.evo_control_commands
  set claimed_at = now() - interval '3 minutes',
      lease_expires_at = now() - interval '3 minutes'
  where id = v_id;

  perform public.evo_claim_controller_command(v_worker);
  select status into v_status from private.evo_control_commands where id = v_id;
  if v_status <> 'failed' then
    raise exception 'Expired hosted execute command was incorrectly requeued.';
  end if;

  -- Exhausting the bounded attempt budget dead-letters an expired hosted read command.
  insert into private.evo_control_commands(command, payload, attempt_count, requested_by)
  values ('github_repositories', '{}'::jsonb, 2, '11111111-1111-4111-8111-111111111111')
  returning id into v_id;

  v_claim := public.evo_claim_controller_command(v_worker);
  if v_claim is null or (v_claim->>'id')::uuid <> v_id or (v_claim->>'attempt_count')::integer <> 3 then
    raise exception 'Final permitted attempt was not claimed.';
  end if;

  update private.evo_control_commands
  set claimed_at = now() - interval '3 minutes',
      lease_expires_at = now() - interval '3 minutes'
  where id = v_id;

  perform public.evo_claim_controller_command(v_worker);
  select status into v_status from private.evo_control_commands where id = v_id;
  if v_status <> 'dead_letter' then
    raise exception 'Exhausted command was not moved to dead_letter.';
  end if;

  -- Workspace filesystem commands remain exclusive to the Codespace worker.
  insert into private.evo_control_commands(command, payload, requested_by)
  values ('workspace_status', '{}'::jsonb, '11111111-1111-4111-8111-111111111111')
  returning id into v_id;

  v_claim := public.evo_claim_controller_command(v_worker);
  if v_claim is not null then
    raise exception 'Hosted controller claimed a Codespace workspace command.';
  end if;
  v_claim := public.evo_claim_command();
  if v_claim is null or (v_claim->>'id')::uuid <> v_id then
    raise exception 'Codespace worker did not claim its workspace command.';
  end if;
  perform public.evo_complete_command(v_id, '{"clean":true}'::jsonb, null, false);

  if has_function_privilege('anon', 'public.evo_claim_command()', 'EXECUTE')
     or has_function_privilege('authenticated', 'public.evo_claim_command()', 'EXECUTE')
     or not has_function_privilege('service_role', 'public.evo_claim_command()', 'EXECUTE')
     or has_function_privilege('anon', 'public.evo_claim_controller_command(uuid)', 'EXECUTE')
     or has_function_privilege('authenticated', 'public.evo_claim_controller_command(uuid)', 'EXECUTE')
     or not has_function_privilege('service_role', 'public.evo_claim_controller_command(uuid)', 'EXECUTE') then
    raise exception 'Queue claim function ACL is not service-role-only.';
  end if;

  if has_table_privilege('anon', 'private.evo_control_command_events', 'SELECT')
     or has_table_privilege('authenticated', 'private.evo_control_command_events', 'SELECT') then
    raise exception 'Queue audit events are exposed to client roles.';
  end if;
end;
$$;

rollback;
