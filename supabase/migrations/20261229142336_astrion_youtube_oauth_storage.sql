create table if not exists public.astrion_youtube_oauth_states (
  state_hash text primary key,
  user_id uuid not null references auth.users(id) on delete cascade,
  expires_at timestamptz not null,
  consumed_at timestamptz,
  created_at timestamptz not null default now()
);
create index if not exists astrion_youtube_oauth_states_expiry_idx
  on public.astrion_youtube_oauth_states (expires_at);
create table if not exists public.astrion_youtube_connections (
  user_id uuid primary key references auth.users(id) on delete cascade,
  encrypted_tokens text not null,
  channel jsonb,
  scope text not null default 'https://www.googleapis.com/auth/youtube.readonly',
  updated_at timestamptz not null default now()
);
alter table public.astrion_youtube_oauth_states enable row level security;
alter table public.astrion_youtube_connections enable row level security;
revoke all on public.astrion_youtube_oauth_states from anon, authenticated;
revoke all on public.astrion_youtube_connections from anon, authenticated;
grant all on public.astrion_youtube_oauth_states to service_role;
grant all on public.astrion_youtube_connections to service_role;