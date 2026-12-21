-- ASTRION supervised task queue, development foundation.
-- Review and apply only after a separate migration approval. This file is NOT deployed by this PR.

create table if not exists public.agent_tasks (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  created_by uuid not null references auth.users(id) on delete cascade,
  task_id text not null check (task_id ~ '^[A-Z0-9][A-Z0-9._-]{2,63}$'),
  owner_agent text not null check (char_length(owner_agent) between 2 and 64),
  objective text not null check (char_length(objective) between 10 and 2000),
  deliverable text not null check (char_length(deliverable) between 3 and 1000),
  acceptance_criteria jsonb not null
    check (jsonb_typeof(acceptance_criteria) = 'array'
      and jsonb_array_length(acceptance_criteria) between 1 and 20
      and octet_length(acceptance_criteria::text) <= 10000),
  requested_actions text[] not null
    check (cardinality(requested_actions) between 1 and 20),
  risk_level text not null check (risk_level in ('low','medium','high','critical')),
  approval_required boolean not null default false,
  approval_reason text check (approval_reason is null or char_length(approval_reason) <= 1000),
  input_refs jsonb not null default '[]'::jsonb
    check (jsonb_typeof(input_refs) = 'array' and octet_length(input_refs::text) <= 10000),
  status text not null default 'queued'
    check (status in ('queued','approval_required','blocked','running','completed','failed','cancelled')),
  result jsonb not null default '{}'::jsonb
    check (jsonb_typeof(result) = 'object' and octet_length(result::text) <= 30000),
  failure_code text check (failure_code is null or char_length(failure_code) <= 120),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint agent_tasks_tenant_task_unique unique (tenant_id, task_id),
  constraint agent_tasks_high_risk_approval check (
    risk_level not in ('high','critical') or approval_required = true
  ),
  constraint agent_tasks_approval_reason check (
    approval_required = false or nullif(trim(approval_reason), '') is not null
  )
);

create index if not exists agent_tasks_queue_idx
  on public.agent_tasks (status, created_at)
  where status in ('queued','approval_required');

create index if not exists agent_tasks_tenant_created_idx
  on public.agent_tasks (tenant_id, created_at desc);

alter table public.agent_tasks enable row level security;

create policy "tenant members can read agent tasks"
on public.agent_tasks for select to authenticated
using ((select private.is_tenant_member(tenant_id)));

create policy "members can enqueue their own agent tasks"
on public.agent_tasks for insert to authenticated
with check (
  (select private.is_tenant_member(tenant_id))
  and created_by = (select auth.uid())
  and status = 'queued'
  and result = '{}'::jsonb
  and failure_code is null
);

-- Browser clients can enqueue and inspect tasks, but cannot alter worker state,
-- fabricate results, approve themselves, or delete the audit trail.
revoke all on table public.agent_tasks from anon, authenticated;
grant select on public.agent_tasks to authenticated;
grant insert (
  tenant_id,
  created_by,
  task_id,
  owner_agent,
  objective,
  deliverable,
  acceptance_criteria,
  requested_actions,
  risk_level,
  approval_required,
  approval_reason,
  input_refs
) on public.agent_tasks to authenticated;

-- Only trusted server-side workers should receive the service_role credential.
grant select, insert, update, delete on public.agent_tasks to service_role;


-- Durable worker leases and atomic claiming. A lease permits recovery after a
-- worker crash without allowing two workers to claim the same task concurrently.
alter table public.agent_tasks
  add column worker_id text,
  add column claimed_at timestamptz,
  add column lease_expires_at timestamptz,
  add column attempt_count smallint not null default 0 check (attempt_count >= 0),
  add column max_attempts smallint not null default 3 check (max_attempts between 1 and 10),
  add column completed_at timestamptz,
  add constraint agent_tasks_lease_fields check (
    (status = 'running' and worker_id is not null and claimed_at is not null and lease_expires_at is not null)
    or
    (status <> 'running' and worker_id is null and lease_expires_at is null)
  );

create index if not exists agent_tasks_expired_lease_idx
  on public.agent_tasks (lease_expires_at)
  where status = 'running';

create or replace function private.claim_next_agent_task(worker_name text, lease_seconds integer default 300)
returns setof public.agent_tasks
language plpgsql
security definer
set search_path = ''
as $$
declare
  claimed public.agent_tasks;
begin
  if worker_name is null or char_length(trim(worker_name)) not between 3 and 80 then
    raise exception 'Invalid worker name' using errcode = '22023';
  end if;
  if lease_seconds not between 30 and 900 then
    raise exception 'Lease must be between 30 and 900 seconds' using errcode = '22023';
  end if;

  -- Exhausted leases are terminally failed instead of remaining stuck as running.
  update public.agent_tasks
  set status = 'failed',
      worker_id = null,
      lease_expires_at = null,
      failure_code = 'lease_expired_max_attempts',
      updated_at = now()
  where status = 'running'
    and lease_expires_at < now()
    and attempt_count >= max_attempts;

  with candidate as (
    select id
    from public.agent_tasks
    where attempt_count < max_attempts
      and (
        status = 'queued'
        or (status = 'running' and lease_expires_at < now())
      )
    order by created_at
    for update skip locked
    limit 1
  )
  update public.agent_tasks task
  set status = 'running',
      worker_id = trim(worker_name),
      claimed_at = now(),
      lease_expires_at = now() + make_interval(secs => lease_seconds),
      attempt_count = attempt_count + 1,
      updated_at = now()
  from candidate
  where task.id = candidate.id
  returning task.* into claimed;

  if claimed.id is null then
    return;
  end if;
  return next claimed;
  return;
end;
$$;

create or replace function private.finish_agent_task(
  task_uuid uuid,
  worker_name text,
  final_status text,
  result_payload jsonb default '{}'::jsonb,
  failure text default null
)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  changed integer;
begin
  if final_status not in ('completed','failed','blocked','approval_required') then
    raise exception 'Final status must be completed, failed, blocked or approval_required' using errcode = '22023';
  end if;
  if result_payload is null or jsonb_typeof(result_payload) <> 'object'
     or octet_length(result_payload::text) > 30000 then
    raise exception 'Invalid result payload' using errcode = '22023';
  end if;
  if failure is not null and char_length(failure) > 120 then
    raise exception 'Failure code is too long' using errcode = '22023';
  end if;

  update public.agent_tasks
  set status = final_status,
      result = result_payload,
      failure_code = failure,
      worker_id = null,
      lease_expires_at = null,
      completed_at = case when final_status = 'completed' then now() else null end,
      updated_at = now()
  where id = task_uuid
    and status = 'running'
    and worker_id = trim(worker_name);

  get diagnostics changed = row_count;
  return changed = 1;
end;
$$;

revoke all on function private.claim_next_agent_task(text, integer) from public, anon, authenticated;
revoke all on function private.finish_agent_task(uuid, text, text, jsonb, text) from public, anon, authenticated;
grant usage on schema private to service_role;
grant execute on function private.claim_next_agent_task(text, integer) to service_role;
grant execute on function private.finish_agent_task(uuid, text, text, jsonb, text) to service_role;

-- Public PostgREST wrappers are invoker-rights and executable only by the
-- server-side worker role. The privileged implementation remains in private.
create or replace function public.claim_next_agent_task(worker_name text, lease_seconds integer default 300)
returns setof public.agent_tasks
language sql
security invoker
set search_path = ''
as $$
  select * from private.claim_next_agent_task(worker_name, lease_seconds);
$$;

create or replace function public.finish_agent_task(
  task_uuid uuid,
  worker_name text,
  final_status text,
  result_payload jsonb default '{}'::jsonb,
  failure text default null
)
returns boolean
language sql
security invoker
set search_path = ''
as $$
  select private.finish_agent_task(task_uuid, worker_name, final_status, result_payload, failure);
$$;

revoke all on function public.claim_next_agent_task(text, integer) from public, anon, authenticated;
revoke all on function public.finish_agent_task(uuid, text, text, jsonb, text) from public, anon, authenticated;
grant execute on function public.claim_next_agent_task(text, integer) to service_role;
grant execute on function public.finish_agent_task(uuid, text, text, jsonb, text) to service_role;
