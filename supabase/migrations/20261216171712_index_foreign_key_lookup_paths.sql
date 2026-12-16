-- Add covering indexes for foreign-key lookup and delete/update checks.
-- These also address Supabase's unindexed_foreign_keys performance finding.
create index if not exists memberships_user_id_idx
  on public.memberships (user_id);

create index if not exists enquiries_created_by_idx
  on public.enquiries (created_by);
