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
