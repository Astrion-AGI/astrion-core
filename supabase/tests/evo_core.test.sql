-- E.V.O. persistence/RLS integration test. Synthetic users only; transaction rolled back.
begin;
insert into auth.users (id,aud,role,email,encrypted_password,email_confirmed_at,raw_app_meta_data,raw_user_meta_data,created_at,updated_at) values
('33333333-3333-4333-8333-333333333333','authenticated','authenticated','evo-user-a@example.invalid','',now(),'{}'::jsonb,'{}'::jsonb,now(),now()),
('44444444-4444-4444-8444-444444444444','authenticated','authenticated','evo-user-b@example.invalid','',now(),'{}'::jsonb,'{}'::jsonb,now(),now())
on conflict (id) do nothing;
set local role authenticated;
do $$
declare tenant_a uuid; tenant_b uuid; record_a uuid; visible_count integer; changed_count integer; rejected boolean := false;
begin
 perform set_config('request.jwt.claim.sub','33333333-3333-4333-8333-333333333333',true);
 tenant_a := public.create_tenant('EVO Workspace A','en');
 insert into public.evo_records(tenant_id,created_by,record_type,title,payload,tags)
 values(tenant_a,auth.uid(),'decision','Synthetic decision','{"decision":"keep both tracks active"}'::jsonb,array['evo','test']) returning id into record_a;
 perform set_config('request.jwt.claim.sub','44444444-4444-4444-8444-444444444444',true);
 tenant_b := public.create_tenant('EVO Workspace B','fr');
 insert into public.evo_records(tenant_id,created_by,record_type,title,payload)
 values(tenant_b,auth.uid(),'memory','Private synthetic record','{"note":"tenant B only"}'::jsonb);
 perform set_config('request.jwt.claim.sub','33333333-3333-4333-8333-333333333333',true);
 select count(*) into visible_count from public.evo_records where tenant_id=tenant_b;
 if visible_count <> 0 then raise exception 'RLS failure: cross-tenant read'; end if;
 update public.evo_records set title='tampered' where tenant_id=tenant_b;
 get diagnostics changed_count = row_count;
 if changed_count <> 0 then raise exception 'RLS failure: cross-tenant update'; end if;
 begin
  insert into public.evo_records(tenant_id,created_by,record_type,title) values(tenant_b,auth.uid(),'memory','cross-tenant attempt');
 exception when insufficient_privilege then rejected := true;
 end;
 if not rejected then raise exception 'RLS failure: cross-tenant insert'; end if;
 update public.evo_records set title='Updated own decision' where id=record_a;
 get diagnostics changed_count = row_count;
 if changed_count <> 1 then raise exception 'RLS failure: owner update denied'; end if;
 delete from public.evo_records where id=record_a;
 get diagnostics changed_count = row_count;
 if changed_count <> 1 then raise exception 'RLS failure: owner delete denied'; end if;
end;
$$;
rollback;
