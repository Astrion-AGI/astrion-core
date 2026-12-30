
alter table private.evo_control_commands
  drop constraint if exists evo_control_commands_command_check;

alter table private.evo_control_commands
  add constraint evo_control_commands_command_check
  check (
    (
      command = any (array[
        'start','status','stop','navigate','inspect','plan','prepare','execute',
        'github_status','github_repositories','github_issues','github_pulls','github_workflows',
        'workspace_status','workspace_read','workspace_apply','workspace_test',
        'code_generate','code_repair','codespaces_status','codespaces_start','codespaces_stop',
        'codespaces_restart','browser_health','engineering_task_create','engineering_task_get',
        'engineering_task_read','engineering_task_transition','engineering_task_attach',
        'engineering_task_coordinate_proposal','engineering_task_approve',
        'github_dispatch_racing_proposal','github_racing_proposal_status','video_research'
      ]::text[])
    )
    or (
      command = any (array['workspace_apply','workspace_test']::text[])
      and status = any (array['completed','failed','dead_letter']::text[])
    )
  );
