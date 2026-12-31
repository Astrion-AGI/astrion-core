-- Ensure pgcrypto is available in a predictable extension schema on fresh PostgreSQL test stacks.
create schema if not exists extensions;
create extension if not exists pgcrypto with schema extensions;

-- Owner-paired, pull-based Cloud Shell lane.
-- Cloud Shell uses only the public Supabase key plus a one-time pairing code;
-- its durable device token is stored hashed here and locally with mode 0600.
-- Only fixed read-only task IDs can be queued or claimed in this first stage.

create schema if not exists private;
revoke all on schema private from public, anon, authenticated;
grant usage on schema private to authenticated, service_role;

-- Resolve pgcrypto's installed schema from pg_extension instead of assuming
-- whether a Supabase or plain PostgreSQL test instance installed it in public.
create or replace function private.evo_cloud_shell_hash(p_value text)
returns text
language plpgsql
stable
security definer
set search_path = ''
as $function$
declare crypto_schema name; result_hash text;
begin
  select n.nspname into crypto_schema
  from pg_extension e join pg_namespace n on n.oid = e.extnamespace
  where e.extname = 'pgcrypto';
  if crypto_schema is null then raise exception 'pgcrypto extension is required.'; end if;
  execute format('select encode(%I.digest(convert_to($1, ''UTF8''), ''sha256''), ''hex'')', crypto_schema)
    into result_hash using p_value;
  return result_hash;
end;
$function$;

create or replace function private.evo_cloud_shell_random_token()
returns text
language plpgsql
volatile
security definer
set search_path = ''
as $function$
declare crypto_schema name; result_token text;
begin
  select n.nspname into crypto_schema
  from pg_extension e join pg_namespace n on n.oid = e.extnamespace
  where e.extname = 'pgcrypto';
  if crypto_schema is null then raise exception 'pgcrypto extension is required.'; end if;
  execute format('select encode(%I.gen_random_bytes(32), ''hex'')', crypto_schema)
    into result_token;
  return result_token;
end;
$function$;

revoke all on function private.evo_cloud_shell_hash(text) from public, anon, authenticated;
revoke all on function private.evo_cloud_shell_random_token() from public, anon, authenticated;

create table if not exists private.evo_cloud_shell_pairings (
  code_hash text primary key check (code_hash ~ '^[a-f0-9]{64}$'),
  owner_id uuid not null references auth.users(id) on delete cascade,
  expires_at timestamptz not null,
  consumed_at timestamptz,
  created_at timestamptz not null default now()
);

create table if not exists private.evo_cloud_shell_devices (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references auth.users(id) on delete cascade,
  device_name text not null check (length(device_name) between 1 and 64),
  token_hash text not null unique check (token_hash ~ '^[a-f0-9]{64}$'),
  token_expires_at timestamptz not null,
  last_seen_at timestamptz,
  last_status text not null default 'paired' check (last_status in ('paired','online','idle','running','stopped','error')),
  last_details jsonb not null default '{}'::jsonb check (jsonb_typeof(last_details) = 'object' and octet_length(last_details::text) <= 1500),
  revoked_at timestamptz,
  created_at timestamptz not null default now()
);

create table if not exists private.evo_cloud_shell_tasks (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references auth.users(id) on delete cascade,
  device_id uuid not null references private.evo_cloud_shell_devices(id) on delete cascade,
  task_id text not null check (task_id = any(array['inspect','recovery_check','browser_agent_tests']::text[])),
  payload jsonb not null default '{}'::jsonb check (payload = '{}'::jsonb),
  status text not null default 'queued' check (status in ('queued','running','completed','failed','cancelled')),
  lease_token uuid,
  lease_expires_at timestamptz,
  result jsonb check (result is null or (jsonb_typeof(result) = 'object' and octet_length(result::text) <= 24000)),
  error text check (error is null or length(error) <= 500),
  created_at timestamptz not null default now(),
  claimed_at timestamptz,
  completed_at timestamptz
);

create index if not exists evo_cloud_shell_tasks_device_queue_idx
  on private.evo_cloud_shell_tasks(device_id, created_at)
  where status = 'queued';

create table if not exists private.evo_cloud_shell_task_events (
  id bigint generated always as identity primary key,
  task_id uuid not null references private.evo_cloud_shell_tasks(id) on delete cascade,
  device_id uuid not null references private.evo_cloud_shell_devices(id) on delete cascade,
  event_type text not null check (event_type = any(array['queued','claimed','completed','failed','lease_expired','device_revoked']::text[])),
  details jsonb not null default '{}'::jsonb check (jsonb_typeof(details) = 'object' and octet_length(details::text) <= 1500),
  created_at timestamptz not null default now()
);

alter table private.evo_cloud_shell_pairings enable row level security;
alter table private.evo_cloud_shell_devices enable row level security;
alter table private.evo_cloud_shell_tasks enable row level security;
alter table private.evo_cloud_shell_task_events enable row level security;
revoke all on private.evo_cloud_shell_pairings, private.evo_cloud_shell_devices,
  private.evo_cloud_shell_tasks, private.evo_cloud_shell_task_events
  from public, anon, authenticated;
grant select, insert, update, delete on private.evo_cloud_shell_pairings to service_role;
grant select, insert, update, delete on private.evo_cloud_shell_devices to service_role;
grant select, insert, update, delete on private.evo_cloud_shell_tasks to service_role;
grant select, insert on private.evo_cloud_shell_task_events to service_role;

create or replace function public.evo_cloud_shell_create_pairing(p_code_hash text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $function$
declare
  caller uuid := auth.uid();
  expiry timestamptz := now() + interval '10 minutes';
begin
  if caller is null then raise exception 'Authentication required.' using errcode = '42501'; end if;
  if not exists(select 1 from public.memberships where user_id = caller and role = 'owner') then
    raise exception 'ASTRION workspace owner membership is required.' using errcode = '42501';
  end if;
  if p_code_hash is null or p_code_hash !~ '^[a-f0-9]{64}$' then
    raise exception 'Pairing code hash is invalid.' using errcode = '22023';
  end if;
  delete from private.evo_cloud_shell_pairings where expires_at < now() or consumed_at is not null;
  insert into private.evo_cloud_shell_pairings(code_hash, owner_id, expires_at)
  values (lower(p_code_hash), caller, expiry);
  return jsonb_build_object('expires_at', expiry, 'expires_in_seconds', 600);
end;
$function$;

create or replace function public.evo_cloud_shell_pair_device(p_pairing_code text, p_device_name text default 'cloud-shell')
returns jsonb
language plpgsql
security definer
set search_path = ''
as $function$
declare
  pairing_owner uuid;
  new_device_id uuid := gen_random_uuid();
  raw_token text := private.evo_cloud_shell_random_token();
  safe_name text := coalesce(nullif(trim(p_device_name), ''), 'cloud-shell');
begin
  if p_pairing_code is null or p_pairing_code !~ '^[a-f0-9]{48}$' then
    raise exception 'Pairing code is invalid or expired.' using errcode = '42501';
  end if;
  if length(safe_name) > 64 or safe_name !~ '^[A-Za-z0-9][A-Za-z0-9 ._-]{0,63}$' then
    raise exception 'Device name is invalid.' using errcode = '22023';
  end if;
  select owner_id into pairing_owner
  from private.evo_cloud_shell_pairings
  where code_hash = private.evo_cloud_shell_hash(p_pairing_code)
    and consumed_at is null and expires_at > now()
  for update;
  if pairing_owner is null then
    raise exception 'Pairing code is invalid, expired, or already used.' using errcode = '42501';
  end if;
  update private.evo_cloud_shell_pairings
  set consumed_at = now()
  where code_hash = private.evo_cloud_shell_hash(p_pairing_code)
    and consumed_at is null;
  insert into private.evo_cloud_shell_devices(id, owner_id, device_name, token_hash, token_expires_at)
  values (new_device_id, pairing_owner, safe_name,
    private.evo_cloud_shell_hash(raw_token),
    now() + interval '30 days');
  return jsonb_build_object('device_id', new_device_id, 'device_token', raw_token,
    'token_expires_at', now() + interval '30 days');
end;
$function$;

create or replace function public.evo_cloud_shell_list_devices()
returns jsonb
language plpgsql
security definer
set search_path = ''
as $function$
declare caller uuid := auth.uid();
begin
  if caller is null or not exists(select 1 from public.memberships where user_id = caller and role = 'owner') then
    raise exception 'ASTRION workspace owner membership is required.' using errcode = '42501';
  end if;
  return coalesce((select jsonb_agg(jsonb_build_object(
    'device_id', id, 'device_name', device_name, 'created_at', created_at,
    'last_seen_at', last_seen_at, 'last_status', last_status,
    'token_expires_at', token_expires_at, 'revoked', revoked_at is not null
  ) order by created_at desc) from private.evo_cloud_shell_devices where owner_id = caller), '[]'::jsonb);
end;
$function$;

create or replace function public.evo_cloud_shell_revoke_device(p_device_id uuid)
returns boolean
language plpgsql
security definer
set search_path = ''
as $function$
declare caller uuid := auth.uid(); changed integer;
begin
  if caller is null or not exists(select 1 from public.memberships where user_id = caller and role = 'owner') then
    raise exception 'ASTRION workspace owner membership is required.' using errcode = '42501';
  end if;
  update private.evo_cloud_shell_devices set revoked_at = coalesce(revoked_at, now()), last_status = 'stopped'
  where id = p_device_id and owner_id = caller and revoked_at is null;
  get diagnostics changed = row_count;
  with cancelled as (
    update private.evo_cloud_shell_tasks set status = 'cancelled', lease_token = null,
      lease_expires_at = null, completed_at = now(), error = 'Cloud Shell device was revoked.'
    where device_id = p_device_id and owner_id = caller and status in ('queued','running')
    returning id, device_id
  )
  insert into private.evo_cloud_shell_task_events(task_id, device_id, event_type, details)
  select id, device_id, 'device_revoked', '{}'::jsonb from cancelled;
  return changed = 1;
end;
$function$;

create or replace function public.evo_cloud_shell_enqueue_task(p_device_id uuid, p_task_id text)
returns uuid
language plpgsql
security definer
set search_path = ''
as $function$
declare caller uuid := auth.uid(); new_id uuid;
begin
  if caller is null or not exists(select 1 from public.memberships where user_id = caller and role = 'owner') then
    raise exception 'ASTRION workspace owner membership is required.' using errcode = '42501';
  end if;
  if p_task_id is null or p_task_id <> all(array['inspect','recovery_check','browser_agent_tests']::text[]) then
    raise exception 'Unsupported Cloud Shell task.' using errcode = '22023';
  end if;
  if not exists(select 1 from private.evo_cloud_shell_devices
    where id = p_device_id and owner_id = caller and revoked_at is null and token_expires_at > now()) then
    raise exception 'An active paired Cloud Shell device is required.' using errcode = '42501';
  end if;
  insert into private.evo_cloud_shell_tasks(owner_id, device_id, task_id)
  values(caller, p_device_id, p_task_id) returning id into new_id;
  insert into private.evo_cloud_shell_task_events(task_id, device_id, event_type, details)
  values(new_id, p_device_id, 'queued', jsonb_build_object('task_id', p_task_id));
  return new_id;
end;
$function$;

create or replace function public.evo_cloud_shell_get_task(p_task_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $function$
declare caller uuid := auth.uid(); result_row jsonb;
begin
  if caller is null or not exists(select 1 from public.memberships where user_id = caller and role = 'owner') then
    raise exception 'ASTRION workspace owner membership is required.' using errcode = '42501';
  end if;
  select jsonb_build_object('id', t.id, 'device_id', t.device_id, 'task_id', t.task_id,
    'status', t.status, 'result', t.result, 'error', t.error,
    'created_at', t.created_at, 'claimed_at', t.claimed_at, 'completed_at', t.completed_at)
  into result_row
  from private.evo_cloud_shell_tasks t
  where t.id = p_task_id and t.owner_id = caller;
  return result_row;
end;
$function$;

create or replace function public.evo_cloud_shell_device_heartbeat(
  p_device_token text, p_status text default 'idle', p_details jsonb default '{}'::jsonb
)
returns boolean
language plpgsql
security definer
set search_path = ''
as $function$
declare changed integer;
begin
  if p_device_token is null or p_device_token !~ '^[a-f0-9]{64}$'
    or p_status is null or p_status <> all(array['online','idle','running','stopped','error']::text[])
    or p_details is null or jsonb_typeof(p_details) <> 'object'
    or octet_length(p_details::text) > 1500 then return false; end if;
  update private.evo_cloud_shell_devices
  set last_seen_at = now(), last_status = p_status,
    last_details = p_details, token_expires_at = now() + interval '30 days'
  where token_hash = private.evo_cloud_shell_hash(p_device_token)
    and revoked_at is null and token_expires_at > now();
  get diagnostics changed = row_count;
  return changed = 1;
end;
$function$;

create or replace function public.evo_cloud_shell_claim_task(p_device_token text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $function$
declare device_row private.evo_cloud_shell_devices%rowtype; task_row jsonb; target_id uuid; new_lease uuid := gen_random_uuid();
begin
  if p_device_token is null or p_device_token !~ '^[a-f0-9]{64}$' then return null; end if;
  select * into device_row from private.evo_cloud_shell_devices
  where token_hash = private.evo_cloud_shell_hash(p_device_token)
    and revoked_at is null and token_expires_at > now()
  for update;
  if not found then return null; end if;
  update private.evo_cloud_shell_devices set last_seen_at = now(), last_status = 'running'
    where id = device_row.id;
  with expired as (
    update private.evo_cloud_shell_tasks set status = 'failed', lease_token = null,
      lease_expires_at = null, completed_at = now(), error = 'Cloud Shell task lease expired; task was not replayed.'
    where device_id = device_row.id and status = 'running' and lease_expires_at < now()
    returning id, device_id
  )
  insert into private.evo_cloud_shell_task_events(task_id, device_id, event_type, details)
  select id, device_id, 'lease_expired', '{}'::jsonb from expired;
  if exists(select 1 from private.evo_cloud_shell_tasks where device_id = device_row.id
      and status = 'running' and lease_expires_at >= now()) then return null; end if;
  select id into target_id from private.evo_cloud_shell_tasks
  where device_id = device_row.id and status = 'queued'
  order by created_at asc for update skip locked limit 1;
  if target_id is null then return null; end if;
  update private.evo_cloud_shell_tasks set status = 'running', claimed_at = now(),
    lease_token = new_lease, lease_expires_at = now() + interval '6 minutes'
  where id = target_id returning to_jsonb(private.evo_cloud_shell_tasks.*) into task_row;
  insert into private.evo_cloud_shell_task_events(task_id, device_id, event_type, details)
  values(target_id, device_row.id, 'claimed', jsonb_build_object('lease_seconds', 360));
  return jsonb_build_object('id', task_row->'id', 'task_id', task_row->'task_id',
    'lease_token', to_jsonb(new_lease), 'lease_expires_at', task_row->'lease_expires_at');
end;
$function$;

create or replace function public.evo_cloud_shell_complete_task(
  p_device_token text, p_task_id uuid, p_lease_token uuid,
  p_result jsonb default null, p_error text default null
)
returns boolean
language plpgsql
security definer
set search_path = ''
as $function$
declare device_id_value uuid; changed integer; event_name text;
begin
  if p_device_token is null or p_device_token !~ '^[a-f0-9]{64}$'
    or p_task_id is null or p_lease_token is null
    or (p_error is null and (p_result is null or jsonb_typeof(p_result) <> 'object' or octet_length(p_result::text) > 24000))
    or (p_error is not null and length(p_error) > 500) then return false; end if;
  select id into device_id_value from private.evo_cloud_shell_devices
  where token_hash = encode(extensions.digest(convert_to(p_device_token, 'UTF8'), 'sha256'), 'hex')
    and revoked_at is null and token_expires_at > now();
  if device_id_value is null then return false; end if;
  update private.evo_cloud_shell_tasks set
    status = case when p_error is null then 'completed' else 'failed' end,
    result = case when p_error is null then p_result else null end,
    error = p_error, completed_at = now(), lease_token = null, lease_expires_at = null
  where id = p_task_id and device_id = device_id_value and status = 'running'
    and lease_token = p_lease_token and lease_expires_at > now();
  get diagnostics changed = row_count;
  if changed <> 1 then return false; end if;
  select status into event_name from private.evo_cloud_shell_tasks where id = p_task_id;
  insert into private.evo_cloud_shell_task_events(task_id, device_id, event_type, details)
  values(p_task_id, device_id_value, event_name,
    jsonb_build_object('has_result', p_error is null, 'error_code', case when p_error is null then null else 'task_failed' end));
  return true;
end;
$function$;

revoke all on function public.evo_cloud_shell_create_pairing(text) from public, anon;
revoke all on function public.evo_cloud_shell_pair_device(text, text) from public;
revoke all on function public.evo_cloud_shell_list_devices() from public, anon;
revoke all on function public.evo_cloud_shell_revoke_device(uuid) from public, anon;
revoke all on function public.evo_cloud_shell_enqueue_task(uuid, text) from public, anon;
revoke all on function public.evo_cloud_shell_get_task(uuid) from public, anon;
revoke all on function public.evo_cloud_shell_device_heartbeat(text, text, jsonb) from public;
revoke all on function public.evo_cloud_shell_claim_task(text) from public;
revoke all on function public.evo_cloud_shell_complete_task(text, uuid, uuid, jsonb, text) from public;

grant execute on function public.evo_cloud_shell_create_pairing(text) to authenticated;
grant execute on function public.evo_cloud_shell_pair_device(text, text) to anon, authenticated;
grant execute on function public.evo_cloud_shell_list_devices() to authenticated;
grant execute on function public.evo_cloud_shell_revoke_device(uuid) to authenticated;
grant execute on function public.evo_cloud_shell_enqueue_task(uuid, text) to authenticated;
grant execute on function public.evo_cloud_shell_get_task(uuid) to authenticated;
grant execute on function public.evo_cloud_shell_device_heartbeat(text, text, jsonb) to anon, authenticated;
grant execute on function public.evo_cloud_shell_claim_task(text) to anon, authenticated;
grant execute on function public.evo_cloud_shell_complete_task(text, uuid, uuid, jsonb, text) to anon, authenticated;

comment on table private.evo_cloud_shell_devices is
  'Owner-paired Cloud Shell agents. Device tokens are stored only as SHA-256 hashes and can be revoked by the owner.';
comment on table private.evo_cloud_shell_tasks is
  'Narrow Cloud Shell pull queue. Only inspect, recovery_check and browser_agent_tests are permitted; no arbitrary commands or write tasks.';
comment on function public.evo_cloud_shell_pair_device(text,text) is
  'Exchanges a one-use ten-minute pairing code for a revocable 30-day device token; returns the token once and stores only its SHA-256 hash.';
comment on function public.evo_cloud_shell_claim_task(text) is
  'Device-token-authenticated Cloud Shell pull claim with one active six-minute lease per paired device.';
