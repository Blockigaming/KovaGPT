-- Organization membership is separate from wallet ownership. No delegated spending.
create table public.developer_organization_members_v1 (
  account_id uuid not null references public.developer_account_owners(account_id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  role text not null check(role in ('viewer','project_manager')),
  state text not null check(state in ('invited','active')),
  expires_at timestamptz not null,
  primary key(account_id,user_id)
);
alter table public.developer_organization_members_v1 enable row level security;
revoke all on public.developer_organization_members_v1 from public,anon,authenticated;
grant select,insert,update,delete on public.developer_organization_members_v1 to service_role;
create index developer_organization_members_user_v1_idx on public.developer_organization_members_v1(user_id,account_id);

create function public.manage_developer_members_v1(p_actor uuid,p_operation text,p_input jsonb)
returns jsonb language plpgsql security invoker set search_path='' as $$
declare a uuid; target uuid; org_owner uuid; member_role text; member_state text; desired_role text; project_name text; changed integer;
begin
  if p_input is null or jsonb_typeof(p_input)<>'object' or pg_column_size(p_input)>4096 then raise exception 'developer_input_invalid'; end if;
  if p_operation<>'list' then
    a:=(p_input->>'accountId')::uuid;
    select o.owner_id into org_owner from public.developer_account_owners o where o.account_id=a;
  end if;
  -- Acquire both identity fences in stable order before the billing lock.
  perform pg_advisory_xact_lock(hashtextextended(least(p_actor,coalesce(org_owner,p_actor))::text,20260903204500));
  if org_owner is not null and org_owner<>p_actor then
    perform pg_advisory_xact_lock(hashtextextended(greatest(p_actor,org_owner)::text,20260903204500));
  end if;
  if not kova_private.auth_user_exists(p_actor) or exists(select 1 from public.account_deletion_fences where user_id=p_actor)
    or exists(select 1 from public.banned_users where user_id=p_actor)
    or exists(select 1 from public.user_preferences where user_id=p_actor and coalesce((settings->>'lockdown_mode')::boolean,false))
    then raise exception 'developer_owner_required' using errcode='42501'; end if;
  perform pg_advisory_xact_lock(hashtextextended('developer_billing',0));
  if p_operation='list' then
    return jsonb_build_object('memberships',coalesce((select jsonb_agg(to_jsonb(r)) from (
      select m.account_id,o.name,m.role,m.state,m.expires_at,
        case when m.state='active' then coalesce((select jsonb_agg(jsonb_build_object('id',p.id,'name',p.name) order by p.name,p.id) from public.developer_projects p where p.account_id=m.account_id),'[]'::jsonb) else '[]'::jsonb end as projects
      from public.developer_organization_members_v1 m join public.developer_account_owners o on o.account_id=m.account_id
      where m.user_id=p_actor and (m.state='active' or m.expires_at>now()) and kova_private.auth_user_exists(o.owner_id)
        and not exists(select 1 from public.account_deletion_fences f where f.user_id=o.owner_id)
        and not exists(select 1 from public.banned_users b where b.user_id=o.owner_id)
        and not exists(select 1 from public.user_preferences u where u.user_id=o.owner_id and coalesce((u.settings->>'lockdown_mode')::boolean,false))
      order by m.account_id limit 100) r),'[]'::jsonb),
      'roster',coalesce((select jsonb_agg(to_jsonb(r)) from (
      select m.account_id,m.user_id,m.role,m.state,m.expires_at from public.developer_organization_members_v1 m
      join public.developer_account_owners o on o.account_id=m.account_id where o.owner_id=p_actor
      and (m.state='active' or m.expires_at>now()) order by m.account_id,m.user_id limit 1000) r),'[]'::jsonb));
  end if;
  a:=(p_input->>'accountId')::uuid;
  select o.owner_id into org_owner from public.developer_account_owners o where o.account_id=a;
  if org_owner is null or not kova_private.auth_user_exists(org_owner) or exists(select 1 from public.account_deletion_fences where user_id=org_owner)
    or exists(select 1 from public.banned_users where user_id=org_owner)
    or exists(select 1 from public.user_preferences where user_id=org_owner and coalesce((settings->>'lockdown_mode')::boolean,false))
    then raise exception 'developer_owner_required' using errcode='42501'; end if;
  if p_operation in ('accept','decline','leave','rename_member_project') then
    select role,state into member_role,member_state from public.developer_organization_members_v1 where account_id=a and user_id=p_actor and (state='active' or expires_at>now());
    if not found then raise exception 'developer_owner_required' using errcode='42501'; end if;
    if p_operation='accept' then
      if member_state='invited' and (select count(*) from public.developer_organization_members_v1 where user_id=p_actor and state='active')>=100 then raise exception 'developer_quota_exceeded'; end if;
      update public.developer_organization_members_v1 set state='active' where account_id=a and user_id=p_actor and state='invited';
    elsif p_operation='rename_member_project' then
      if member_state<>'active' or member_role<>'project_manager' then raise exception 'developer_owner_required' using errcode='42501'; end if;
      project_name:=btrim(p_input->>'name');
      if project_name is null or length(project_name) not between 1 and 80 or project_name ~ '[[:cntrl:]]' then raise exception 'developer_input_invalid'; end if;
      update public.developer_projects set name=project_name where account_id=a and id=(p_input->>'projectId')::uuid;
      if not found then raise exception 'developer_owner_required' using errcode='42501'; end if;
    else
      if (p_operation='decline' and member_state<>'invited') or (p_operation='leave' and member_state<>'active') then raise exception 'developer_owner_required' using errcode='42501'; end if;
      delete from public.developer_organization_members_v1 where account_id=a and user_id=p_actor;
    end if;
    target:=p_actor;
  else
    if org_owner<>p_actor then raise exception 'developer_owner_required' using errcode='42501'; end if;
    target:=(p_input->>'userId')::uuid;
    desired_role:=p_input->>'role';
    if target is null or target=p_actor then raise exception 'developer_input_invalid'; end if;
    if p_operation in ('invite','set_role') and (desired_role is null or desired_role not in ('viewer','project_manager')) then raise exception 'developer_input_invalid'; end if;
    if p_operation='invite' then
      delete from public.developer_organization_members_v1 where account_id=a and state='invited' and expires_at<=now();
      if not exists(select 1 from public.developer_organization_members_v1 where account_id=a and user_id=target) and (select count(*) from public.developer_organization_members_v1 where account_id=a)>=100 then raise exception 'developer_quota_exceeded'; end if;
      if not exists(select 1 from public.developer_organization_members_v1 where account_id=a and user_id=target) and (select count(*) from public.developer_organization_members_v1 where user_id=target and (state='active' or expires_at>now()))>=100 then raise exception 'developer_quota_exceeded'; end if;
      if not kova_private.auth_user_exists(target) or exists(select 1 from public.account_deletion_fences where user_id=target) or exists(select 1 from public.banned_users where user_id=target) then raise exception 'developer_input_invalid'; end if;
      insert into public.developer_organization_members_v1(account_id,user_id,role,state,expires_at) values(a,target,desired_role,'invited',now()+interval '7 days') on conflict do nothing;
    elsif p_operation='set_role' then
      update public.developer_organization_members_v1 set role=desired_role where account_id=a and user_id=target and state='active' and role<>desired_role;
    elsif p_operation='remove' then
      delete from public.developer_organization_members_v1 where account_id=a and user_id=target;
    else raise exception 'developer_input_invalid'; end if;
  end if;
  get diagnostics changed = row_count;
  if changed>0 then
    insert into public.account_audit_entries(user_id,event_type,safe_description,actor_id,target_id,result)
      values(org_owner,'developer_members_'||p_operation,'Developer organization membership or project metadata changed.',p_actor,target::text,'success');
  end if;
  return jsonb_build_object('ok',true);
end $$;
revoke all on function public.manage_developer_members_v1(uuid,text,jsonb) from public,anon,authenticated;
grant execute on function public.manage_developer_members_v1(uuid,text,jsonb) to service_role;
