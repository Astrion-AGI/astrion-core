-- Restore the bounded hosted research commands after the applied
-- 20261229164255 constraint replacement omitted the existing 'research' value.
ALTER TABLE private.evo_control_commands
  DROP CONSTRAINT IF EXISTS evo_control_commands_command_check;

ALTER TABLE private.evo_control_commands
  ADD CONSTRAINT evo_control_commands_command_check
  CHECK (
    command = ANY (ARRAY[
      'start','status','stop','navigate','inspect','research','video_research',
      'plan','prepare','execute',
      'github_status','github_repositories','github_issues','github_pulls','github_workflows',
      'workspace_status','workspace_read','workspace_apply','workspace_test',
      'code_generate','code_repair',
      'codespaces_status','codespaces_start','codespaces_stop','codespaces_restart',
      'browser_health',
      'engineering_task_create','engineering_task_get','engineering_task_read',
      'engineering_task_transition','engineering_task_attach','engineering_task_approve',
      'github_dispatch_racing_proposal','github_racing_proposal_status',
      'dmp_start','dmp_resume','dmp_status'
    ]::text[])
    OR (
      command = ANY (ARRAY['workspace_apply','workspace_test']::text[])
      AND status = ANY (ARRAY['completed','failed','dead_letter']::text[])
    )
  );

COMMENT ON CONSTRAINT evo_control_commands_command_check
  ON private.evo_control_commands IS
  'Finite E.V.O. command allowlist. Includes bounded hosted research, video research and owner-authorized DMP commands; workspace apply/test rows may persist only in terminal states.';
