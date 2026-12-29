-- Extend the private E.V.O. command queue from lifecycle-only control to supervised browser tasks.
-- Browser actions remain allowlisted and the browser service still requires one-time human approval.
alter table private.evo_control_commands
  drop constraint if exists evo_control_commands_command_check;
alter table private.evo_control_commands
  add constraint evo_control_commands_command_check
  check (command in ('start','status','stop','navigate','inspect','plan','prepare','execute'));

alter table private.evo_control_commands
  drop constraint if exists evo_control_commands_payload_check;
alter table private.evo_control_commands
  add constraint evo_control_commands_payload_check
  check (jsonb_typeof(payload) = 'object' and octet_length(payload::text) <= 16384);

comment on table private.evo_control_commands is
  'Private service-role-only queue for E.V.O. lifecycle and supervised browser tasks. Browser actions still require one-time approval.';
