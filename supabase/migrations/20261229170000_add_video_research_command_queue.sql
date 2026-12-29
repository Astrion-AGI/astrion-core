-- Allow owner-authenticated Android research submissions through the hosted E.V.O. controller.
-- video_research already has bounded validation and maps to the private /video-research API.
DO $body$
DECLARE d text;
BEGIN
  SELECT pg_get_functiondef('public.evo_enqueue_workspace_command(text,jsonb)'::regprocedure) INTO d;
  IF position($q$'video_research'$q$ in substring(d from position('if p_command <>' in d))) = 0 THEN
    d := replace(d,
      $q$'engineering_task_approve','github_dispatch_racing_proposal','github_racing_proposal_status'$q$,
      $q$'engineering_task_approve','github_dispatch_racing_proposal','github_racing_proposal_status','video_research'$q$);
    IF position($q$'video_research'$q$ in substring(d from position('if p_command <>' in d))) = 0 THEN
      RAISE EXCEPTION 'Could not safely patch enqueue command allowlist';
    END IF;
    EXECUTE d;
  END IF;

  SELECT pg_get_functiondef('public.evo_enqueue_workspace_command(text,jsonb)'::regprocedure) INTO d;
  IF position($q$'video_research'$q$ in substring(d from position('hosted_commands text[]' in d))) = 0 THEN
    d := replace(d,
      $q$'github_racing_proposal_status'$q$,
      $q$'github_racing_proposal_status','video_research'$q$);
    EXECUTE d;
  END IF;

  SELECT pg_get_functiondef('public.evo_claim_controller_command()'::regprocedure) INTO d;
  IF position($q$'video_research'$q$ in d) = 0 THEN
    d := replace(d,
      $q$'engineering_task_approve'$q$,
      $q$'engineering_task_approve','video_research'$q$);
    EXECUTE d;
  END IF;

  SELECT pg_get_functiondef('public.evo_get_workspace_command(uuid)'::regprocedure) INTO d;
  IF position($q$'video_research'$q$ in d) = 0 THEN
    d := replace(d,
      $q$'engineering_task_approve'$q$,
      $q$'engineering_task_approve','video_research'$q$);
    EXECUTE d;
  END IF;
END $body$;
