-- Service accounts are project-scoped machine principals, not new wallets.
create table public.developer_service_accounts_v1 (
  id uuid primary key default gen_random_uuid(),
  account_id uuid not null,
  project_id uuid not null,
  name text not null check(length(name) between 1 and 80),
  created_at timestamptz not null default now(),
  revoked_at timestamptz,
  foreign key(project_id,account_id) references public.developer_projects(id,account_id) on delete cascade,
  unique(account_id,project_id,name)
);
alter table public.developer_service_accounts_v1 enable row level security;
revoke all on public.developer_service_accounts_v1 from public,anon,authenticated;
grant select,insert,update,delete on public.developer_service_accounts_v1 to service_role;
grant select on public.account_audit_entries to service_role;
alter table public.developer_billing_keys add column service_account_id uuid references public.developer_service_accounts_v1(id) on delete set null;
create index developer_service_keys_v1_idx on public.developer_billing_keys(service_account_id) where service_account_id is not null;
create function public.revoke_deleted_developer_service_v1() returns trigger language plpgsql security invoker set search_path='' as $$
begin
  update public.developer_billing_keys set enabled=false,revoked_at=coalesce(revoked_at,now()) where service_account_id=old.id;
  return old;
end $$;
revoke all on function public.revoke_deleted_developer_service_v1() from public,anon,authenticated;
grant execute on function public.revoke_deleted_developer_service_v1() to service_role;
create trigger developer_service_delete_v1 before delete on public.developer_service_accounts_v1 for each row execute function public.revoke_deleted_developer_service_v1();
create function public.manage_developer_service_v1(p_owner uuid,p_operation text,p_input jsonb) returns jsonb
language plpgsql security invoker set search_path='' as $$
declare a uuid; p uuid; s uuid; n text; result jsonb; prior public.developer_billing_keys%rowtype; changed integer;
begin
  perform pg_advisory_xact_lock(hashtextextended(p_owner::text,20260903204500));
  if not kova_private.auth_user_exists(p_owner) or exists(select 1 from public.account_deletion_fences where user_id=p_owner) or exists(select 1 from public.banned_users where user_id=p_owner)
    or exists(select 1 from public.user_preferences where user_id=p_owner and coalesce((settings->>'lockdown_mode')::boolean,false)) then raise exception 'developer_owner_required' using errcode='42501'; end if;
  perform pg_advisory_xact_lock(hashtextextended('developer_billing',0));
  if p_input is null or jsonb_typeof(p_input)<>'object' or pg_column_size(p_input)>8192 then raise exception 'developer_input_invalid'; end if;
  a:=(p_input->>'accountId')::uuid; p:=(p_input->>'projectId')::uuid; s:=(p_input->>'serviceAccountId')::uuid;
  if not exists(select 1 from public.developer_account_owners where account_id=a and owner_id=p_owner) then raise exception 'developer_owner_required' using errcode='42501'; end if;
  if p_operation='audit' then
    return jsonb_build_object('events',coalesce((select jsonb_agg(to_jsonb(r)) from (select e.event_type,e.target_id,e.created_at from public.account_audit_entries e where e.user_id=p_owner and ((e.event_type like 'developer_service_%' and exists(select 1 from public.developer_service_accounts_v1 sa where sa.id::text=e.target_id and sa.account_id=a)) or (e.event_type like 'developer_key_%' and exists(select 1 from public.developer_billing_keys k where k.id::text=e.target_id and k.account_id=a))) order by e.created_at desc limit 100) r),'[]'::jsonb));
  elsif p_operation='create_service' then
    n:=btrim(p_input->>'name');
    if n is null or length(n) not between 1 and 80 or n ~ '[[:cntrl:]]' or not exists(select 1 from public.developer_projects where account_id=a and id=p) then raise exception 'developer_input_invalid'; end if;
    select id into s from public.developer_service_accounts_v1 where account_id=a and project_id=p and name=n and revoked_at is null;
    if found then return jsonb_build_object('serviceAccountId',s); end if;
    if (select count(*) from public.developer_service_accounts_v1 where account_id=a)>=100 then raise exception 'developer_quota_exceeded'; end if;
    insert into public.developer_service_accounts_v1(account_id,project_id,name) values(a,p,n) returning id into s;
  elsif p_operation='revoke_service' then
    if not exists(select 1 from public.developer_service_accounts_v1 where account_id=a and id=s) then raise exception 'developer_owner_required' using errcode='42501'; end if;
    update public.developer_service_accounts_v1 set revoked_at=now() where account_id=a and id=s and revoked_at is null;
    get diagnostics changed=row_count;
    if changed=0 then return jsonb_build_object('revoked',true); end if;
    update public.developer_billing_keys set enabled=false,revoked_at=coalesce(revoked_at,now()) where account_id=a and service_account_id=s;
  elsif p_operation='revoke_key' then
    select * into prior from public.developer_billing_keys where account_id=a and id=(p_input->>'keyId')::uuid and revoked_at is null;
    result:=public.manage_developer_workspace(p_owner,'revoke_key',p_input);
    if prior.id is null then return result; end if;
    s:=prior.service_account_id;
    if s is null then
      insert into public.account_audit_entries(user_id,event_type,safe_description,actor_id,target_id,result) values(p_owner,'developer_key_revoke','Developer API key revoked.',p_owner,prior.id::text,'success');
      return result;
    end if;
  elsif p_operation='issue_key' then
    if p_input->>'rotateKeyId' is not null then
      select * into prior from public.developer_billing_keys where account_id=a and id=(p_input->>'rotateKeyId')::uuid and revoked_at is null;
      if not found or prior.service_account_id is distinct from s then raise exception 'developer_owner_required' using errcode='42501'; end if;
      if s is not null then
        if prior.project_id<>p then raise exception 'developer_owner_required' using errcode='42501'; end if;
        -- Rotation preserves existing capabilities and key limits, not caller defaults.
        p_input:=p_input||jsonb_build_object('scopes',to_jsonb(prior.capabilities),'limits',(select jsonb_build_object('request',request_limit,'daily',daily_limit,'monthly',monthly_limit,'concurrent',concurrent_limit) from public.developer_billing_limits where account_id=a and scope_type='key' and scope_id=prior.id));
      end if;
    end if;
    if s is not null and not exists(select 1 from public.developer_service_accounts_v1 where id=s and account_id=a and project_id=p and revoked_at is null) then raise exception 'developer_owner_required' using errcode='42501'; end if;
    result:=public.manage_developer_workspace(p_owner,'issue_key',p_input);
    if s is null then
      insert into public.account_audit_entries(user_id,event_type,safe_description,actor_id,target_id,result) values(p_owner,case when p_input->>'rotateKeyId' is null then 'developer_key_issue' else 'developer_key_rotate' end,'Developer API key changed.',p_owner,result->>'keyId','success');
      return result;
    end if;
    update public.developer_billing_keys set service_account_id=s where id=(result->>'keyId')::uuid and account_id=a and project_id=p;
    if not found then raise exception 'developer_change_unavailable'; end if;
  else raise exception 'developer_input_invalid'; end if;
  insert into public.account_audit_entries(user_id,event_type,safe_description,actor_id,target_id,result) values(p_owner,'developer_service_'||p_operation,'Developer service account or credential changed.',p_owner,s::text,'success');
  return coalesce(result,jsonb_build_object('serviceAccountId',s,'ok',true));
end $$;
revoke all on function public.manage_developer_service_v1(uuid,text,jsonb) from public,anon,authenticated;
grant execute on function public.manage_developer_service_v1(uuid,text,jsonb) to service_role;
