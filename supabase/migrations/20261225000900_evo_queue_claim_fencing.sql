-- Fence every queue completion to the exact claim generation. A worker that
-- outlives its lease must not be able to complete a command after another
-- worker has reclaimed it.

ALTER TABLE private.evo_control_commands
  ADD COLUMN IF NOT EXISTS claim_token uuid;

CREATE OR REPLACE FUNCTION private.evo_control_command_claim_token()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, private
AS $function$
BEGIN
  IF NEW.status = 'running' AND (
    TG_OP = 'INSERT' OR OLD.status IS DISTINCT FROM 'running'
    OR OLD.claim_token IS NULL
  ) THEN
    NEW.claim_token := gen_random_uuid();
  ELSIF NEW.status <> 'running' THEN
    NEW.claim_token := NULL;
  END IF;
  RETURN NEW;
END;
$function$;

DROP TRIGGER IF EXISTS evo_control_command_claim_token
  ON private.evo_control_commands;
CREATE TRIGGER evo_control_command_claim_token
  BEFORE INSERT OR UPDATE OF status ON private.evo_control_commands
  FOR EACH ROW EXECUTE FUNCTION private.evo_control_command_claim_token();

CREATE OR REPLACE FUNCTION public.evo_complete_command(
  p_id uuid,
  p_claim_token uuid,
  p_result jsonb,
  p_error text,
  p_retryable boolean
)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, private
AS $function$
DECLARE
  command_name text;
  attempts integer;
  attempt_limit integer;
  safe_retry boolean;
  next_status text;
  changed integer;
  retry_delay integer;
BEGIN
  IF p_claim_token IS NULL THEN
    RETURN false;
  END IF;

  SELECT command, attempt_count, max_attempts
    INTO command_name, attempts, attempt_limit
  FROM private.evo_control_commands
  WHERE id = p_id
    AND status = 'running'
    AND claim_token = p_claim_token
    AND lease_expires_at > now()
  FOR UPDATE;

  IF NOT FOUND THEN
    RETURN false;
  END IF;

  safe_retry := command_name = ANY(ARRAY[
    'status','inspect','github_status','github_repositories',
    'github_issues','github_pulls','github_workflows',
    'codespaces_status','engineering_task_approve'
  ]::text[]);

  IF p_error IS NULL THEN
    next_status := 'completed';
    UPDATE private.evo_control_commands
    SET status = next_status,
        result = coalesce(p_result, '{}'::jsonb),
        error = NULL,
        completed_at = now(),
        lease_expires_at = NULL
    WHERE id = p_id AND status = 'running' AND claim_token = p_claim_token
      AND lease_expires_at > now();
  ELSIF p_retryable AND safe_retry AND attempts < attempt_limit THEN
    retry_delay := least(300, 5 * power(2, greatest(attempts - 1, 0))::integer);
    UPDATE private.evo_control_commands
    SET status = 'queued',
        result = NULL,
        error = left(p_error, 500),
        available_at = now() + make_interval(secs => retry_delay),
        completed_at = NULL,
        lease_expires_at = NULL
    WHERE id = p_id AND status = 'running' AND claim_token = p_claim_token
      AND lease_expires_at > now();
  ELSE
    next_status := CASE
      WHEN p_retryable AND safe_retry AND attempts >= attempt_limit
      THEN 'dead_letter' ELSE 'failed' END;
    UPDATE private.evo_control_commands
    SET status = next_status,
        result = NULL,
        error = left(p_error, 500),
        completed_at = now(),
        lease_expires_at = NULL,
        dead_lettered_at = CASE WHEN next_status = 'dead_letter' THEN now() ELSE NULL END
    WHERE id = p_id AND status = 'running' AND claim_token = p_claim_token
      AND lease_expires_at > now();
  END IF;

  GET DIAGNOSTICS changed = ROW_COUNT;
  IF changed <> 1 THEN
    RETURN false;
  END IF;

  IF p_error IS NULL THEN
    INSERT INTO private.evo_control_command_events(command_id,event_type,attempt,details)
    VALUES (p_id,'completed',attempts,'{}'::jsonb);
  ELSIF p_retryable AND safe_retry AND attempts < attempt_limit THEN
    INSERT INTO private.evo_control_command_events(command_id,event_type,attempt,details)
    VALUES (p_id,'retry_scheduled',attempts,jsonb_build_object('delay_seconds',retry_delay));
  ELSE
    INSERT INTO private.evo_control_command_events(command_id,event_type,attempt,details)
    VALUES (p_id,
      CASE WHEN next_status = 'dead_letter' THEN 'dead_lettered' ELSE 'failed' END,
      attempts,
      jsonb_build_object('retryable',p_retryable,'safe_retry',safe_retry));
  END IF;
  RETURN true;
END;
$function$;

-- Old completion signatures cannot bypass the fencing token.
REVOKE ALL ON FUNCTION public.evo_complete_command(uuid, jsonb, text, boolean)
  FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION public.evo_complete_command(uuid, jsonb, text)
  FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION public.evo_complete_command(uuid, uuid, jsonb, text, boolean)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.evo_complete_command(uuid, uuid, jsonb, text, boolean)
  TO service_role;

COMMENT ON COLUMN private.evo_control_commands.claim_token IS
  'Per-claim fencing token. Rotated on every queued-to-running claim and required for completion.';
