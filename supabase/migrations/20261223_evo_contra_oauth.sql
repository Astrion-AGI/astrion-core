-- Contra OAuth/MCP credentials are encrypted by the Edge Function and never readable by browser roles.
create table if not exists public.evo_provider_connections (
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  provider text not null check (provider = 'contra'),
  access_token_ciphertext text not null,
  access_token_iv text not null,
  refresh_token_ciphertext text,
  refresh_token_iv text,
  token_expires_at timestamptz,
  granted_scopes text[] not null default '{}',
  connected_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  revoked_at timestamptz,
  primary key (tenant_id, user_id, provider),
  check ((refresh_token_ciphertext is null) = (refresh_token_iv is null))
);

create table if not exists public.evo_oauth_transactions (
  id uuid primary key default gen_random_uuid(),
  provider text not null check (provider = 'contra'),
  state_hash text not null unique,
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  code_verifier_ciphertext text not null,
  code_verifier_iv text not null,
  redirect_uri text not null,
  expires_at timestamptz not null,
  consumed_at timestamptz,
  created_at timestamptz not null default now()
);

create index if not exists evo_oauth_transactions_expiry_idx
  on public.evo_oauth_transactions (expires_at)
  where consumed_at is null;

alter table public.evo_provider_connections enable row level security;
alter table public.evo_oauth_transactions enable row level security;

revoke all on public.evo_provider_connections from anon, authenticated;
revoke all on public.evo_oauth_transactions from anon, authenticated;
grant all on public.evo_provider_connections to service_role;
grant all on public.evo_oauth_transactions to service_role;

comment on table public.evo_provider_connections is
  'Server-only encrypted third-party provider credentials; access through the E.V.O. integration Edge Function only.';
comment on table public.evo_oauth_transactions is
  'Server-only, single-use OAuth state and encrypted PKCE verifier records; short expiry.';
