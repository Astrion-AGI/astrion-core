-- Extend the supervised E.V.O. command queue with GitHub App read-only operations.
-- This migration is intentionally additive: no existing rows or permissions are changed.
alter table private.evo_control_commands
  drop constraint if exists evo_control_commands_command_check;

alter table private.evo_control_commands
  add constraint evo_control_commands_command_check
  check (command = any (array[
    'start', 'status', 'stop', 'navigate', 'inspect', 'plan', 'prepare', 'execute',
    'github_status', 'github_repositories', 'github_issues', 'github_pulls', 'github_workflows'
  ]::text[]));
