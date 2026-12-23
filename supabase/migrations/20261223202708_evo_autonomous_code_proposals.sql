-- Keep the remote command allowlist aligned with the autonomous coding
-- proposal and bounded repair commands implemented by the Codespace worker.
ALTER TABLE private.evo_control_commands
  DROP CONSTRAINT evo_control_commands_command_check;

ALTER TABLE private.evo_control_commands
  ADD CONSTRAINT evo_control_commands_command_check
  CHECK (command = ANY (ARRAY[
    'start',
    'status',
    'stop',
    'navigate',
    'inspect',
    'plan',
    'prepare',
    'execute',
    'github_status',
    'github_repositories',
    'github_issues',
    'github_pulls',
    'github_workflows',
    'workspace_status',
    'workspace_read',
    'workspace_apply',
    'workspace_test',
    'code_generate',
    'code_repair'
  ]::text[]));
