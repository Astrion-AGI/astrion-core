-- Authenticated owner-only bounded E.V.O. engineering task feed.
BEGIN;
INSERT INTO auth.users (
  id, aud, role, email, encrypted_password, email_confirmed_at,
  raw_app_meta_data, raw_user_meta_data, created_at, updated_at
) VALUES
  ('41111111-1111-4111-8111-111111111111', 'authenticated', 'authenticated', 'feed-owner-a@example.invalid', '', now(), '{}'::jsonb, '{}'::jsonb, now(), now()),
  ('42222222-2222-4222-8222-222222222222', 'authenticated', 'authenticated', 'feed-owner-b@example.invalid', '', now(), '{}'::jsonb, '{}'::jsonb, now(), now()),
  ('43333333-3333-4333-8333-333333333333', 'authenticated', 'authenticated', 'feed-non-owner@example.invalid', '', now(), '{}'::jsonb, '{}'::jsonb, now(), now())
ON CONFLICT (id) DO NOTHING;
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claim.sub', '41111111-1111-4111-8111-111111111111', true);
SELECT public.create_tenant('E.V.O. Feed Owner A', 'en');
SELECT set_config('request.jwt.claim.sub', '42222222-2222-4222-8222-222222222222', true);
SELECT public.create_tenant('E.V.O. Feed Owner B', 'en');
RESET ROLE;
INSERT INTO private.evo_engineering_tasks (
  task_id, requested_by, repository, base_ref, state, revision, snapshot
) VALUES
  ('task-feed-owner-a1', '41111111-1111-4111-8111-111111111111', 'Astrion-AGI/astrion-core', 'main', 'blocked', 1,
   jsonb_build_object('taskId','task-feed-owner-a1','requestedBy','41111111-1111-4111-8111-111111111111','objective','Owner A blocked task','state','blocked','revision',1,'error','Waiting for owner review','events',jsonb_build_array(jsonb_build_object('revision',0,'to','queued','message','Accepted'),jsonb_build_object('revision',1,'to','blocked','message','Waiting for owner review')))),
  ('task-feed-owner-a2', '41111111-1111-4111-8111-111111111111', 'Astrion-AGI/astrion-core', 'main', 'queued', 0,
   jsonb_build_object('taskId','task-feed-owner-a2','requestedBy','41111111-1111-4111-8111-111111111111','objective','Owner A queued task','state','queued','revision',0,'events',jsonb_build_array(jsonb_build_object('revision',0,'to','queued','message','Accepted')))),
  ('task-feed-owner-b1', '42222222-2222-4222-8222-222222222222', 'Astrion-AGI/astrion-core', 'main', 'queued', 0,
   jsonb_build_object('taskId','task-feed-owner-b1','requestedBy','42222222-2222-4222-8222-222222222222','objective','Owner B private task','state','queued','revision',0,'events',jsonb_build_array(jsonb_build_object('revision',0,'to','queued','message','Private'))));
SET LOCAL ROLE authenticated;
DO $$
DECLARE
  feed jsonb;
  rejected boolean := false;
BEGIN
  PERFORM set_config('request.jwt.claim.sub', '41111111-1111-4111-8111-111111111111', true);
  feed := public.evo_list_owner_engineering_tasks(20);
  IF jsonb_array_length(feed) <> 2
     OR NOT (feed @> '[{"taskId":"task-feed-owner-a1","blockedReason":"Waiting for owner review"}]'::jsonb)
     OR NOT (feed @> '[{"taskId":"task-feed-owner-a2"}]'::jsonb)
     OR feed @> '[{"taskId":"task-feed-owner-b1"}]'::jsonb THEN
    RAISE EXCEPTION 'Owner A task feed is incomplete or contains another owner task: %', feed;
  END IF;
  IF jsonb_array_length(public.evo_list_owner_engineering_tasks(1)) <> 1 THEN
    RAISE EXCEPTION 'Task feed limit was not enforced.';
  END IF;
  BEGIN
    PERFORM public.evo_list_owner_engineering_tasks(51);
  EXCEPTION WHEN invalid_parameter_value THEN
    rejected := true;
  END;
  IF NOT rejected THEN RAISE EXCEPTION 'Oversized task feed limit was not rejected.'; END IF;
  PERFORM set_config('request.jwt.claim.sub', '43333333-3333-4333-8333-333333333333', true);
  rejected := false;
  BEGIN
    PERFORM public.evo_list_owner_engineering_tasks(20);
  EXCEPTION WHEN insufficient_privilege THEN
    rejected := true;
  END;
  IF NOT rejected THEN RAISE EXCEPTION 'Non-owner task feed request was not rejected.'; END IF;
  PERFORM set_config('request.jwt.claim.sub', '', true);
  rejected := false;
  BEGIN
    PERFORM public.evo_list_owner_engineering_tasks(20);
  EXCEPTION WHEN insufficient_privilege THEN
    rejected := true;
  END;
  IF NOT rejected THEN RAISE EXCEPTION 'Unauthenticated task feed request was not rejected.'; END IF;
END;
$$;
RESET ROLE;
DO $$
BEGIN
  IF has_function_privilege('anon', 'public.evo_list_owner_engineering_tasks(integer)', 'EXECUTE')
     OR NOT has_function_privilege('authenticated', 'public.evo_list_owner_engineering_tasks(integer)', 'EXECUTE') THEN
    RAISE EXCEPTION 'Owner task feed privileges are not correctly scoped.';
  END IF;
END;
$$;
ROLLBACK;
