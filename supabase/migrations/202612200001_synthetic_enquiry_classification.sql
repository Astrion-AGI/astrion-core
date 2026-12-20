-- Existing development workspace enquiries are synthetic test records.
-- New development enquiries are explicitly marked synthetic by the authenticated API.
alter table public.enquiries
  add column if not exists is_synthetic boolean not null default false;

update public.enquiries
set is_synthetic = true
where is_synthetic = false;
