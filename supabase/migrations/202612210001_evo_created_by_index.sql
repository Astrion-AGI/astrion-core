-- Cover the E.V.O. creator foreign key for update/delete checks and joins.
-- Source migration only in this commit; do not assume it is applied to the hosted project.
create index if not exists evo_records_created_by_idx
  on public.evo_records (created_by);
