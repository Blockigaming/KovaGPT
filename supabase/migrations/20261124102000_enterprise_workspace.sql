begin;

create table public.enterprise_workspace_contracts (
  organization_id uuid primary key references public.organizations(id) on delete restrict,
  state text not null default 'active' check (state in ('active','suspended','canceled')),
  seat_count integer not null check (seat_count between 1 and 100),
  plan jsonb not null check (jsonb_typeof(plan)='object' and pg_column_size(plan)<=65536),
  revision bigint not null default 1 check (revision>0),
  started_at timestamptz not null default now(),
  valid_until timestamptz,
  updated_at timestamptz not null default now(),
  check (valid_until is null or valid_until>started_at)
);

create table public.enterprise_workspace_resources (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.enterprise_workspace_contracts(organization_id) on delete restrict,
  kind text not null check (kind in ('knowledge','agent','resource')),
  title text not null check (char_length(btrim(title)) between 1 and 120),
  content text not null check (char_length(btrim(content)) between 1 and 12000),
  revision bigint not null default 1 check (revision>0),
  updated_by uuid references auth.users(id) on delete set null,
  updated_at timestamptz not null default now()
);
create index enterprise_workspace_resource_list on public.enterprise_workspace_resources(organization_id,kind,updated_at desc,id);
alter table public.enterprise_workspace_contracts enable row level security;
alter table public.enterprise_workspace_resources enable row level security;
revoke all on public.enterprise_workspace_contracts,public.enterprise_workspace_resources from public,anon,authenticated;
grant select,insert,update,delete on public.enterprise_workspace_contracts,public.enterprise_workspace_resources to service_role;

create function public.activate_enterprise_workspace(
  p_organization_id uuid,p_owner uuid,p_name text,p_seat_count integer,p_plan jsonb,p_actor uuid,p_expected_email text,p_valid_until timestamptz default null
) returns jsonb language plpgsql security invoker set search_path='' as $$
declare
  v_contract public.enterprise_workspace_contracts%rowtype;
begin
  if p_organization_id is null or p_actor is null or p_owner is null
    or char_length(btrim(coalesce(p_name,''))) not between 1 and 100
    or p_seat_count is null or p_seat_count not between 1 and 100
    or jsonb_typeof(p_plan) is distinct from 'object' or pg_column_size(p_plan)>65536
    or (p_valid_until is not null and p_valid_until<=now()) then
    raise exception 'enterprise_workspace_invalid' using errcode='22023';
  end if;
  perform kova_private.lock_organization_accounts(array[p_actor,p_owner]);
  if kova_private.verified_auth_user_for_email(p_expected_email) is distinct from p_owner
    or not kova_private.auth_account_available(p_actor,true)
    or not kova_private.auth_account_available(p_owner,true) then
    raise exception 'enterprise_workspace_identity_unavailable' using errcode='42501';
  end if;
  perform pg_advisory_xact_lock(hashtextextended(p_organization_id::text,20261124102000));
  select * into v_contract from public.enterprise_workspace_contracts where organization_id=p_organization_id;
  if found then
    if v_contract.plan is distinct from p_plan or v_contract.seat_count<>p_seat_count
      or v_contract.valid_until is distinct from p_valid_until
      or not exists(select 1 from public.organizations o
          join public.organization_members m on m.organization_id=o.id
          where o.id=p_organization_id and o.name=btrim(p_name)
            and m.user_id=p_owner and m.role='owner' and m.revoked_at is null) then
      raise exception 'enterprise_workspace_activation_conflict' using errcode='40001';
    end if;
    return jsonb_build_object('organizationId',v_contract.organization_id,'state',v_contract.state,'revision',v_contract.revision);
  end if;
  if (select count(*) from public.organization_members m join public.organizations o on o.id=m.organization_id
      where m.user_id=p_owner and m.revoked_at is null and o.state='active')>=100 then
    raise exception 'enterprise_workspace_membership_capacity' using errcode='54000';
  end if;
  insert into public.organizations(id,name,created_by,policy_version)
    values(p_organization_id,btrim(p_name),p_owner,'enterprise');
  insert into public.enterprise_workspace_contracts(organization_id,seat_count,plan,valid_until)
    values (p_organization_id,p_seat_count,p_plan,p_valid_until) returning * into v_contract;
  insert into public.organization_members(organization_id,user_id,role)
    values (p_organization_id,p_owner,'owner');
  insert into public.organization_audit_events(organization_id,actor_user_id,subject_user_id,action,details)
    values (p_organization_id,p_actor,p_owner,'enterpriseActivate',jsonb_build_object('seats',p_seat_count));
  return jsonb_build_object('organizationId',p_organization_id,'state',v_contract.state,'revision',v_contract.revision);
end$$;
revoke all on function public.activate_enterprise_workspace(uuid,uuid,text,integer,jsonb,uuid,text,timestamptz) from public,anon,authenticated;
grant execute on function public.activate_enterprise_workspace(uuid,uuid,text,integer,jsonb,uuid,text,timestamptz) to service_role;

create function kova_private.enforce_enterprise_workspace_seats()
returns trigger language plpgsql security definer set search_path='' as $$
declare v_contract public.enterprise_workspace_contracts%rowtype;
begin
  if new.revoked_at is not null then return new; end if;
  if tg_op='UPDATE' and old.revoked_at is null and old.organization_id=new.organization_id then return new; end if;
  -- Tenant mutations and SCIM already take this lock. Serialize all other
  -- membership entry points against the same row before counting occupied seats.
  perform 1 from public.organizations o where o.id=new.organization_id for update;
  select * into v_contract from public.enterprise_workspace_contracts c where c.organization_id=new.organization_id;
  if found then
    if v_contract.state<>'active' or v_contract.valid_until<=now() then
      raise exception 'enterprise_workspace_not_active' using errcode='42501';
    end if;
    if (select count(*) from public.organization_members m
        where m.organization_id=new.organization_id and m.revoked_at is null
          and m.user_id<>new.user_id)>=v_contract.seat_count then
      raise exception 'enterprise_workspace_seat_limit' using errcode='54000';
    end if;
  end if;
  return new;
end$$;
revoke all on function kova_private.enforce_enterprise_workspace_seats() from public,anon,authenticated;
create trigger enforce_enterprise_workspace_seats before insert or update of revoked_at,organization_id
  on public.organization_members for each row execute function kova_private.enforce_enterprise_workspace_seats();

create function kova_private.enforce_enterprise_contract_seat_reduction()
returns trigger language plpgsql security definer set search_path='' as $$
begin
  if new.seat_count>=old.seat_count then return new; end if;
  perform 1 from public.organizations o where o.id=new.organization_id for update;
  if (select count(*) from public.organization_members m
      where m.organization_id=new.organization_id and m.revoked_at is null)>new.seat_count then
    raise exception 'enterprise_workspace_seats_in_use' using errcode='54000';
  end if;
  return new;
end$$;
revoke all on function kova_private.enforce_enterprise_contract_seat_reduction() from public,anon,authenticated;
create trigger enforce_enterprise_contract_seat_reduction before update of seat_count
  on public.enterprise_workspace_contracts for each row execute function kova_private.enforce_enterprise_contract_seat_reduction();

create function public.read_enterprise_organization_scope(p_actor uuid,p_organization_id uuid default null)
returns jsonb language sql stable security invoker set search_path='' as $$
  select coalesce(jsonb_agg(jsonb_build_object(
    'id',c.organization_id,'active',c.state='active' and (c.valid_until is null or c.valid_until>now()),'role',m.role,
    'models',coalesce((select jsonb_agg(e.key order by e.key) from jsonb_each(
      case when jsonb_typeof(c.plan#>'{entitlements,models}')='object'
        then c.plan#>'{entitlements,models}' else '{}'::jsonb end
    ) e where case when jsonb_typeof(e.value)='number' then (e.value#>>'{}')::numeric>0 else false end),'[]'::jsonb),
    'reasoning',case when jsonb_typeof(c.plan#>'{entitlements,reasoning}')='array'
      then c.plan#>'{entitlements,reasoning}' else '[]'::jsonb end,
    'canAdminister',c.plan#>'{entitlements,features,workspaceAdministration}'='true'::jsonb,
    'canKnowledge',c.plan#>'{entitlements,features,companyKnowledge}'='true'::jsonb,
    'canAgents',c.plan#>'{entitlements,features,workspaceAgents}'='true'::jsonb,
    'canResources',c.plan#>'{entitlements,features,sharedResources}'='true'::jsonb,
    'canImages',coalesce(c.plan#>'{entitlements,features,imageGeneration}'='true'::jsonb,false),
    'canManageMembers',coalesce((c.plan#>'{entitlements,administration}') ? 'members',false),
    'canSso',c.plan#>'{entitlements,features,sso}'='true'::jsonb,
    'canAnalyze',c.plan#>'{entitlements,features,usageAnalytics}'='true'::jsonb,
    'canAudit',c.plan#>'{entitlements,features,auditLogs}'='true'::jsonb,
    'canSecure',c.plan#>'{entitlements,features,securitySettings}'='true'::jsonb,
    'seats',c.seat_count)), '[]'::jsonb)
  from public.enterprise_workspace_contracts c
  join public.organizations o on o.id=c.organization_id and o.state='active'
  left join public.organization_members m on m.organization_id=c.organization_id and m.user_id=p_actor and m.revoked_at is null
  where (p_organization_id is null or p_organization_id=c.organization_id)
    and kova_private.auth_account_available(p_actor,true)
    and (m.user_id is not null or exists(select 1 from public.organization_invitations i
      where i.organization_id=c.organization_id and i.recipient_user_id=p_actor
      and i.state='pending' and i.expires_at>now()))
$$;
revoke all on function public.read_enterprise_organization_scope(uuid,uuid) from public,anon,authenticated;
grant execute on function public.read_enterprise_organization_scope(uuid,uuid) to service_role;

create function public.access_enterprise_workspace_resources(
  p_actor uuid,p_org uuid,p_kind text,p_operation text,p_id uuid default null,
  p_revision bigint default null,p_title text default null,p_content text default null
) returns jsonb language plpgsql security invoker set search_path='' as $$
declare
  v_contract public.enterprise_workspace_contracts%rowtype; v_role text;
  v_resource public.enterprise_workspace_resources%rowtype; v_features jsonb;
  v_event text; v_seats_used integer; v_resources jsonb;
  v_storage_used bigint; v_storage_limit jsonb;
begin
  if p_org is null or p_kind not in ('knowledge','agent','resource') or p_kind is null
    or p_operation not in ('list','read','create','update','delete') or p_operation is null then
    raise exception 'enterprise_resource_invalid' using errcode='22023';
  end if;
  perform kova_private.lock_organization_accounts(array[p_actor]);
  if not kova_private.auth_account_available(p_actor,true) then
    raise exception 'enterprise_workspace_forbidden' using errcode='42501';
  end if;
  if p_operation in ('list','read') then
    perform 1 from public.organizations o where o.id=p_org and o.state='active' for share;
  else
    perform 1 from public.organizations o where o.id=p_org and o.state='active' for update;
  end if;
  if not found then raise exception 'enterprise_workspace_forbidden' using errcode='42501'; end if;
  select * into v_contract from public.enterprise_workspace_contracts c where c.organization_id=p_org and c.state='active'
    and (c.valid_until is null or c.valid_until>now()) for share;
  select m.role into v_role from public.organization_members m where m.organization_id=p_org and m.user_id=p_actor and m.revoked_at is null;
  if v_contract.organization_id is null or v_role is null then
    raise exception 'enterprise_workspace_forbidden' using errcode='42501';
  end if;
  v_features:=v_contract.plan#>'{entitlements,features}';
  if v_features->(case p_kind when 'knowledge' then 'companyKnowledge'
      when 'agent' then 'workspaceAgents' else 'sharedResources' end) is distinct from 'true'::jsonb then
    raise exception 'enterprise_resource_not_entitled' using errcode='42501';
  end if;
  if p_operation='list' then
    select count(*) into v_seats_used from public.organization_members m where m.organization_id=p_org and m.revoked_at is null;
    select coalesce(jsonb_agg(x order by x.updated_at desc,x.id),'[]'::jsonb) into v_resources from (
      select id,title,revision,updated_at from public.enterprise_workspace_resources
      where organization_id=p_org and kind=p_kind order by updated_at desc,id
    ) x;
    select coalesce(sum(octet_length(title)::bigint+octet_length(content)),0) into v_storage_used
      from public.enterprise_workspace_resources where organization_id=p_org;
    v_storage_limit:=v_contract.plan#>'{entitlements,limits,storageBytes}';
    return jsonb_build_object('resources',v_resources,'seats',v_contract.seat_count,'seatsUsed',v_seats_used,
      'textStorageBytes',v_storage_used,'storageLimitBytes',
      case when jsonb_typeof(v_storage_limit)='number' then v_storage_limit else null end,
      'canEdit',v_role in ('owner','admin') and v_features->'workspaceAdministration'='true'::jsonb
      and coalesce((v_contract.plan#>'{entitlements,administration}') ? 'resources',false));
  end if;
  if p_operation not in ('read','create') and (p_revision is null or p_revision<1) then
    raise exception 'enterprise_resource_invalid' using errcode='22023';
  end if;
  if p_operation<>'create' then
    select * into v_resource from public.enterprise_workspace_resources where id=p_id and organization_id=p_org and kind=p_kind;
    if not found then raise exception 'enterprise_resource_missing' using errcode='P0002'; end if;
    if p_operation='read' then
      return jsonb_build_object('id',v_resource.id,'title',v_resource.title,'content',v_resource.content,'revision',v_resource.revision);
    end if;
    if p_revision<>v_resource.revision then raise exception 'enterprise_resource_conflict' using errcode='40001'; end if;
  end if;
  if v_role not in ('owner','admin') or v_features->'workspaceAdministration' is distinct from 'true'::jsonb
    or not coalesce((v_contract.plan#>'{entitlements,administration}') ? 'resources',false) then
    raise exception 'enterprise_resource_forbidden' using errcode='42501';
  end if;
  if p_operation in ('create','update') and (char_length(btrim(coalesce(p_title,''))) not between 1 and 120
    or char_length(btrim(coalesce(p_content,''))) not between 1 and 12000) then
    raise exception 'enterprise_resource_invalid' using errcode='22023';
  end if;
  if p_operation='create' then
    if (select count(*) from public.enterprise_workspace_resources where organization_id=p_org and kind=p_kind)>=250 then
      raise exception 'enterprise_resource_capacity' using errcode='54000';
    end if;
    insert into public.enterprise_workspace_resources(organization_id,kind,title,content,updated_by)
      values(p_org,p_kind,btrim(p_title),btrim(p_content),p_actor) returning * into v_resource;
    v_event:='enterpriseResourceCreate';
  elsif p_operation='update' then
    update public.enterprise_workspace_resources set title=btrim(p_title),content=btrim(p_content),updated_by=p_actor,
      revision=revision+1,updated_at=now()
      where id=p_id and organization_id=p_org returning * into v_resource;
    v_event:='enterpriseResourceUpdate';
  else
    delete from public.enterprise_workspace_resources where id=p_id and organization_id=p_org;
    v_event:='enterpriseResourceDelete';
  end if;
  insert into public.organization_audit_events(organization_id,actor_user_id,action,details)
    values(p_org,p_actor,v_event,jsonb_build_object('resourceId',v_resource.id,'kind',p_kind));
  return jsonb_build_object('id',v_resource.id,'revision',v_resource.revision);
end$$;
revoke all on function public.access_enterprise_workspace_resources(uuid,uuid,text,text,uuid,bigint,text,text) from public,anon,authenticated;
grant execute on function public.access_enterprise_workspace_resources(uuid,uuid,text,text,uuid,bigint,text,text) to service_role;

-- Enterprise resource storage is measured in actual UTF-8 bytes across all
-- knowledge, agent, and shared-text collections. The organization lock makes
-- concurrent insert/update decisions atomic with contract amendments.
create function kova_private.enforce_enterprise_resource_storage()
returns trigger language plpgsql security invoker set search_path='' as $$
declare
  v_contract public.enterprise_workspace_contracts%rowtype;
  v_limit jsonb;
  v_used bigint;
  v_added bigint;
  v_previous bigint:=0;
begin
  if tg_op='UPDATE' then
    if new.organization_id is distinct from old.organization_id then
      raise exception 'enterprise_resource_tenant_changed' using errcode='42501';
    end if;
    v_previous:=octet_length(old.title)::bigint+octet_length(old.content);
  end if;
  perform 1 from public.organizations where id=new.organization_id and state='active' for update;
  if not found then raise exception 'enterprise_workspace_forbidden' using errcode='42501'; end if;
  select * into v_contract from public.enterprise_workspace_contracts
    where organization_id=new.organization_id and state='active'
      and (valid_until is null or valid_until>now()) for share;
  if not found then raise exception 'enterprise_workspace_forbidden' using errcode='42501'; end if;
  if v_contract.plan#>array['entitlements','features',
      case new.kind when 'knowledge' then 'companyKnowledge'
        when 'agent' then 'workspaceAgents' when 'resource' then 'sharedResources' end]
      is distinct from 'true'::jsonb then
    raise exception 'enterprise_resource_not_entitled' using errcode='42501';
  end if;
  v_limit:=v_contract.plan#>'{entitlements,limits,storageBytes}';
  -- Legacy agreements without this optional limit retain the existing
  -- resource-count caps. An explicit zero-byte agreement permits no growth.
  if v_limit is null then return new; end if;
  if jsonb_typeof(v_limit) is distinct from 'number' then
    raise exception 'enterprise_resource_storage_invalid' using errcode='22023';
  end if;
  if (v_limit#>>'{}')::numeric not between 0 and 1000000000000
    or scale((v_limit#>>'{}')::numeric)<>0 then
    raise exception 'enterprise_resource_storage_invalid' using errcode='22023';
  end if;
  v_added:=octet_length(new.title)::bigint+octet_length(new.content);
  -- Allow shrinking an existing resource even after a contract reduces its cap.
  if tg_op='UPDATE' and v_added<=v_previous then return new; end if;
  select coalesce(sum(octet_length(title)::bigint+octet_length(content)),0) into v_used
    from public.enterprise_workspace_resources where organization_id=new.organization_id;
  if v_used-v_previous+v_added>(v_limit#>>'{}')::bigint then
    raise exception 'enterprise_resource_storage_limit' using errcode='54000';
  end if;
  return new;
end;
$$;
create trigger enforce_enterprise_resource_storage
before insert or update of organization_id,kind,title,content on public.enterprise_workspace_resources
for each row execute function kova_private.enforce_enterprise_resource_storage();
revoke all on function kova_private.enforce_enterprise_resource_storage() from public,anon,authenticated;
grant execute on function kova_private.enforce_enterprise_resource_storage() to service_role;

commit;
