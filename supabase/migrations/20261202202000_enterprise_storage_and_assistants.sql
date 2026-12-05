begin;

-- Original files remain private to their explicit organization. Personal Library
-- objects keep their existing owner binding and never inherit an organization.
create table public.enterprise_workspace_files (
  id uuid primary key,
  organization_id uuid not null references public.enterprise_workspace_contracts(organization_id),
  owner_id uuid not null,
  source text not null default 'upload' check(source in ('upload','work')),
  storage_write_state text not null default 'unstarted' check(storage_write_state in ('unstarted','inflight','confirmed','rejected')),
  storage_write_id uuid,
  constraint enterprise_workspace_file_write_identity check(
    (storage_write_state='unstarted' and storage_write_id is null)
    or (storage_write_state<>'unstarted' and storage_write_id is not null)),
  request_id uuid not null,
  generation uuid not null unique default gen_random_uuid(),
  contract_revision bigint not null check(contract_revision>0),
  storage_path text not null unique,
  file_name text not null check(char_length(file_name) between 1 and 200),
  mime_type text not null,
  size_bytes bigint not null check(size_bytes between 8 and 10485760),
  sha256 text not null check(sha256 ~ '^[a-f0-9]{64}$'),
  extracted_text text not null default '' check(octet_length(extracted_text)<=200000),
  state text not null default 'pending' check(state in ('pending','ready','deleting','deleted')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  foreign key (organization_id,request_id) references public.enterprise_workspace_usage(organization_id,request_id)
);
create index enterprise_workspace_files_list on public.enterprise_workspace_files(organization_id,state,created_at desc,id);
alter table public.enterprise_workspace_files enable row level security;
revoke all on public.enterprise_workspace_files from public,anon,authenticated;
grant select,insert,update,delete on public.enterprise_workspace_files to service_role;

-- Authorization wrappers admit writes; these private helpers bind the exact
-- immutable file and attempt so late receipts can settle after revocation.
create function kova_private.claim_enterprise_storage_write(
  p_actor uuid,p_id uuid,p_generation uuid,p_attempt uuid,p_source text
) returns jsonb language plpgsql security invoker set search_path='' as $$
declare item public.enterprise_workspace_files%rowtype;
begin
  if p_attempt is null then raise exception 'enterprise_file_write_invalid' using errcode='22023'; end if;
  select * into item from public.enterprise_workspace_files where id=p_id and owner_id=p_actor
    and generation=p_generation and source=p_source for update;
  if not found or item.state<>'pending' then raise exception 'enterprise_file_write_conflict' using errcode='40001'; end if;
  if item.storage_write_state in ('inflight','confirmed') then
    return jsonb_build_object('claimed',false,'attemptId',item.storage_write_id,'state',item.storage_write_state);
  end if;
  if item.storage_write_id=p_attempt then raise exception 'enterprise_file_write_conflict' using errcode='40001'; end if;
  update public.enterprise_workspace_files set storage_write_state='inflight',storage_write_id=p_attempt,updated_at=now() where id=p_id;
  return jsonb_build_object('claimed',true,'attemptId',p_attempt,'state','inflight');
end;
$$;

create function kova_private.finish_enterprise_storage_write(
  p_actor uuid,p_id uuid,p_generation uuid,p_attempt uuid,p_outcome text,p_source text
) returns boolean language plpgsql security invoker set search_path='' as $$
declare item public.enterprise_workspace_files%rowtype;
begin
  if p_outcome is null or p_outcome not in ('confirmed','rejected') then
    raise exception 'enterprise_file_write_invalid' using errcode='22023';
  end if;
  select * into item from public.enterprise_workspace_files where id=p_id and owner_id=p_actor
    and generation=p_generation and source=p_source for update;
  if not found or item.storage_write_id is distinct from p_attempt or p_attempt is null then
    raise exception 'enterprise_file_write_conflict' using errcode='40001';
  end if;
  if item.storage_write_state=p_outcome then return true; end if;
  if item.storage_write_state<>'inflight' then return false; end if;
  update public.enterprise_workspace_files set storage_write_state=p_outcome,updated_at=now() where id=p_id;
  return true;
end;
$$;

create function public.claim_enterprise_file_write(p_actor uuid,p_org uuid,p_id uuid,p_generation uuid,p_attempt uuid)
returns jsonb language plpgsql security invoker set search_path='' as $$
declare scope jsonb; item public.enterprise_workspace_files%rowtype;
begin
  perform kova_private.lock_organization_accounts(array[p_actor]);
  perform 1 from public.organizations where id=p_org and state='active' for update;
  if not found then raise exception 'enterprise_workspace_forbidden' using errcode='42501'; end if;
  scope:=public.read_enterprise_execution_scope(p_actor,p_org,'fileUploads');
  select * into item from public.enterprise_workspace_files where id=p_id and organization_id=p_org
    and owner_id=p_actor and generation=p_generation and source='upload' for update;
  if not found or item.contract_revision is distinct from (scope->>'revision')::bigint then
    raise exception 'enterprise_file_write_conflict' using errcode='40001';
  end if;
  return kova_private.claim_enterprise_storage_write(p_actor,p_id,p_generation,p_attempt,'upload');
end;
$$;

create function public.finish_enterprise_file_write(p_actor uuid,p_id uuid,p_generation uuid,p_attempt uuid,p_outcome text)
returns boolean language sql security invoker set search_path='' as $$
  select kova_private.finish_enterprise_storage_write(p_actor,p_id,p_generation,p_attempt,p_outcome,'upload');
$$;

revoke all on function kova_private.claim_enterprise_storage_write(uuid,uuid,uuid,uuid,text),
  kova_private.finish_enterprise_storage_write(uuid,uuid,uuid,uuid,text,text),
  public.claim_enterprise_file_write(uuid,uuid,uuid,uuid,uuid),
  public.finish_enterprise_file_write(uuid,uuid,uuid,uuid,text) from public,anon,authenticated;
grant execute on function kova_private.claim_enterprise_storage_write(uuid,uuid,uuid,uuid,text),
  kova_private.finish_enterprise_storage_write(uuid,uuid,uuid,uuid,text,text),
  public.claim_enterprise_file_write(uuid,uuid,uuid,uuid,uuid),
  public.finish_enterprise_file_write(uuid,uuid,uuid,uuid,text) to service_role;

create function public.reserve_enterprise_file_upload(
  p_actor uuid,p_org uuid,p_req uuid,p_id uuid,p_name text,p_mime text,p_size bigint,p_sha256 text,p_text text
) returns jsonb language plpgsql security invoker set search_path='' as $$
declare
  scope jsonb; item public.enterprise_workspace_files%rowtype;
  used bigint; capacity jsonb; extension text; generation uuid:=gen_random_uuid();
begin
  if p_req is null or p_id is null or p_size is null or p_size not between 8 and 10485760
    or p_sha256 is null or p_sha256 !~ '^[a-f0-9]{64}$' or p_text is null or octet_length(p_text)>200000
    or char_length(coalesce(p_name,'')) not between 1 and 200 or p_name ~ '[[:cntrl:]/\\]' then
    raise exception 'enterprise_file_invalid' using errcode='22023';
  end if;
  extension:=lower(substring(p_name from '\.([^.]+)$'));
  if (case extension when 'pdf' then 'application/pdf'
    when 'docx' then 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
    when 'xlsx' then 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
    when 'pptx' then 'application/vnd.openxmlformats-officedocument.presentationml.presentation' end) is distinct from p_mime
    or extension not in ('pdf','docx','xlsx','pptx') or p_mime is null then
    raise exception 'enterprise_file_invalid' using errcode='22023';
  end if;
  perform kova_private.lock_organization_accounts(array[p_actor]);
  perform 1 from public.organizations where id=p_org and state='active' for update;
  if not found then raise exception 'enterprise_workspace_forbidden' using errcode='42501'; end if;
  scope:=public.read_enterprise_execution_scope(p_actor,p_org,'fileUploads');
  select * into item from public.enterprise_workspace_files where id=p_id for update;
  if found then
    if item.source<>'upload' or item.organization_id<>p_org or item.owner_id<>p_actor or item.request_id<>p_req
      or item.file_name<>p_name or item.mime_type<>p_mime or item.size_bytes<>p_size or item.sha256<>p_sha256
      or item.extracted_text<>p_text or item.state not in ('pending','ready')
      or item.contract_revision<>(scope->>'revision')::bigint then
      raise exception 'enterprise_file_conflict' using errcode='40001';
    end if;
    return to_jsonb(item)-'extracted_text';
  end if;
  capacity:=scope#>'{entitlements,limits,storageBytes}';
  if jsonb_typeof(capacity) is distinct from 'number' then
    raise exception 'enterprise_storage_not_entitled' using errcode='42501';
  end if;
  select coalesce(sum(size_bytes+octet_length(extracted_text)),0) into used
    from public.enterprise_workspace_files where organization_id=p_org and state<>'deleted';
  select used+coalesce(sum(octet_length(title)::bigint+octet_length(content)),0) into used
    from public.enterprise_workspace_resources where organization_id=p_org;
  if used+p_size+octet_length(p_text)>(capacity#>>'{}')::bigint
    or (select count(*) from public.enterprise_workspace_files where organization_id=p_org and state<>'deleted')>=1000 then
    raise exception 'enterprise_storage_limit' using errcode='54000';
  end if;
  perform public.reserve_enterprise_execution(p_actor,p_org,p_req,(scope->>'revision')::bigint,
    'fileUploads',jsonb_build_object('uploadCount',1,'uploadBytes',p_size),0);
  if not public.dispatch_enterprise_feature_usage(p_actor,p_org,p_req,(scope->>'revision')::bigint) then
    raise exception 'enterprise_file_dispatch_failed' using errcode='40001';
  end if;
  insert into public.enterprise_workspace_files(id,organization_id,owner_id,request_id,generation,contract_revision,
    storage_path,file_name,mime_type,size_bytes,sha256,extracted_text)
    values(p_id,p_org,p_actor,p_req,generation,(scope->>'revision')::bigint,
      'enterprise/'||p_org::text||'/'||generation::text||'.'||extension,p_name,p_mime,p_size,p_sha256,p_text)
    returning * into item;
  return to_jsonb(item)-'extracted_text';
end;
$$;

create function public.access_enterprise_file(p_actor uuid,p_org uuid,p_id uuid,p_generation uuid,p_operation text)
returns jsonb language plpgsql security invoker set search_path='' as $$
declare scope jsonb; item public.enterprise_workspace_files%rowtype; result jsonb;
begin
  if p_operation is null or p_operation not in ('list','read','publish','retire','deleted') then
    raise exception 'enterprise_file_invalid' using errcode='22023';
  end if;
  perform kova_private.lock_organization_accounts(array[p_actor]);
  perform 1 from public.organizations where id=p_org and state='active' for update;
  if not found then raise exception 'enterprise_workspace_forbidden' using errcode='42501'; end if;
  scope:=public.read_enterprise_execution_scope(p_actor,p_org,'fileUploads');
  if p_operation='list' then
    select coalesce(jsonb_agg(x order by x.created_at desc,x.id),'[]'::jsonb) into result from (
      select id,generation,file_name,mime_type,size_bytes,owner_id,created_at,state from public.enterprise_workspace_files
        where organization_id=p_org and (state='ready' or (owner_id=p_actor and state in ('pending','deleting'))) order by created_at desc,id limit 1000
    ) x;
    return jsonb_build_object('files',result,'storageBytes',
      (select coalesce(sum(size_bytes+octet_length(extracted_text)),0) from public.enterprise_workspace_files
        where organization_id=p_org and state<>'deleted'));
  end if;
  select * into item from public.enterprise_workspace_files
    where id=p_id and organization_id=p_org and generation=p_generation for update;
  if not found then raise exception 'enterprise_file_missing' using errcode='P0002'; end if;
  if p_operation='read' then
    if item.state<>'ready' then raise exception 'enterprise_file_missing' using errcode='P0002'; end if;
    return to_jsonb(item)-'extracted_text';
  end if;
  if item.owner_id<>p_actor and not (scope->>'role' in ('owner','admin')
    and scope#>'{entitlements,features,workspaceAdministration}'='true'::jsonb
    and coalesce((scope#>'{entitlements,administration}') ? 'resources',false)) then
    raise exception 'enterprise_file_forbidden' using errcode='42501';
  end if;
  if p_operation='publish' then
    if item.owner_id<>p_actor or item.state not in ('pending','ready') or item.storage_write_state<>'confirmed'
      or item.contract_revision<>(scope->>'revision')::bigint then
      raise exception 'enterprise_file_conflict' using errcode='40001';
    end if;
    if not public.finish_enterprise_feature_usage(p_actor,p_org,item.request_id,
      jsonb_build_object('uploadCount',1,'uploadBytes',item.size_bytes),0) then
      raise exception 'enterprise_file_settlement_failed' using errcode='40001';
    end if;
    update public.enterprise_workspace_files set state='ready',updated_at=now() where id=item.id;
  elsif p_operation='retire' then
    if item.state='deleted' then return to_jsonb(item)-'extracted_text'; end if;
    -- Even an interrupted transfer consumed the bounded upload admission. Do
    -- not reopen uploads on ambiguous storage responses.
    if item.state='pending' then
      perform public.finish_enterprise_feature_usage(item.owner_id,p_org,item.request_id,null,null);
    end if;
    update public.enterprise_workspace_files set state='deleting',updated_at=now() where id=item.id;
  else
    if item.state not in ('deleting','deleted') then
      raise exception 'enterprise_file_conflict' using errcode='40001';
    end if;
    if item.storage_write_state='inflight' then raise exception 'enterprise_file_write_unresolved' using errcode='40001'; end if;
    update public.enterprise_workspace_files set state='deleted',extracted_text='',updated_at=now() where id=item.id;
  end if;
  select * into item from public.enterprise_workspace_files where id=item.id;
  return to_jsonb(item)-'extracted_text';
end;
$$;

alter table public.enterprise_workspace_resources drop constraint enterprise_workspace_resources_kind_check;
alter table public.enterprise_workspace_resources add constraint enterprise_workspace_resources_kind_check
  check(kind in ('knowledge','agent','resource','assistant'));

create function kova_private.enforce_enterprise_assistant_capacity()
returns trigger language plpgsql security invoker set search_path='' as $$
declare capacity jsonb;
begin
  if new.kind<>'assistant' or (tg_op='UPDATE' and old.kind='assistant' and old.organization_id=new.organization_id) then return new; end if;
  perform 1 from public.organizations where id=new.organization_id for update;
  select plan#>'{entitlements,limits,customAssistants}' into capacity from public.enterprise_workspace_contracts
    where organization_id=new.organization_id and state='active' and (valid_until is null or valid_until>now())
      and plan#>'{entitlements,features,customAssistants}'='true'::jsonb for share;
  if jsonb_typeof(capacity) is distinct from 'number' or (capacity#>>'{}')::bigint<1
    or (select count(*) from public.enterprise_workspace_resources where organization_id=new.organization_id and kind='assistant')>=(capacity#>>'{}')::bigint then
    raise exception 'enterprise_custom_assistant_limit' using errcode='54000';
  end if;
  return new;
end;
$$;
create trigger enforce_enterprise_assistant_capacity before insert or update of kind,organization_id
  on public.enterprise_workspace_resources for each row execute function kova_private.enforce_enterprise_assistant_capacity();

revoke all on function public.reserve_enterprise_file_upload(uuid,uuid,uuid,uuid,text,text,bigint,text,text),
  public.access_enterprise_file(uuid,uuid,uuid,uuid,text),kova_private.enforce_enterprise_assistant_capacity()
  from public,anon,authenticated;
grant execute on function public.reserve_enterprise_file_upload(uuid,uuid,uuid,uuid,text,text,bigint,text,text),
  public.access_enterprise_file(uuid,uuid,uuid,uuid,text),kova_private.enforce_enterprise_assistant_capacity()
  to service_role;

create or replace function public.read_enterprise_organization_scope(p_actor uuid,p_organization_id uuid default null)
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
    'features',coalesce(c.plan#>'{entitlements,features}','{}'::jsonb),
    'canAssistants',coalesce(c.plan#>'{entitlements,features,customAssistants}'='true'::jsonb,false),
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

create or replace function public.access_enterprise_workspace_resources(
  p_actor uuid,p_org uuid,p_kind text,p_operation text,p_id uuid default null,
  p_revision bigint default null,p_title text default null,p_content text default null
) returns jsonb language plpgsql security invoker set search_path='' as $$
declare
  v_contract public.enterprise_workspace_contracts%rowtype; v_role text;
  v_resource public.enterprise_workspace_resources%rowtype; v_features jsonb;
  v_event text; v_seats_used integer; v_resources jsonb;
  v_storage_used bigint; v_storage_limit jsonb;
begin
  if p_org is null or p_kind not in ('knowledge','agent','resource','assistant') or p_kind is null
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
      when 'agent' then 'workspaceAgents' when 'assistant' then 'customAssistants' else 'sharedResources' end) is distinct from 'true'::jsonb then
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
      'textStorageBytes',v_storage_used,'fileStorageBytes',(select coalesce(sum(size_bytes+octet_length(extracted_text)),0) from public.enterprise_workspace_files where organization_id=p_org and state<>'deleted'),'storageLimitBytes',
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

create or replace function kova_private.enforce_enterprise_resource_storage()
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
        when 'agent' then 'workspaceAgents' when 'assistant' then 'customAssistants' when 'resource' then 'sharedResources' end]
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
  select v_used+coalesce(sum(size_bytes+octet_length(extracted_text)),0) into v_used from public.enterprise_workspace_files where organization_id=new.organization_id and state<>'deleted';
  if v_used-v_previous+v_added>(v_limit#>>'{}')::bigint then
    raise exception 'enterprise_resource_storage_limit' using errcode='54000';
  end if;
  return new;
end;
$$;

create or replace function public.read_enterprise_inference_context(p_actor uuid, p_org uuid, p_resources uuid[])
returns jsonb language plpgsql security invoker set search_path='' as $$
declare
  v_contract public.enterprise_workspace_contracts%rowtype;
  v_resources jsonb;
begin
  if not kova_private.auth_account_available(p_actor,true)
    or not exists(select 1 from public.organization_members m
      where m.organization_id=p_org and m.user_id=p_actor and m.revoked_at is null) then
    raise exception 'enterprise_workspace_forbidden' using errcode='42501';
  end if;
  select c.* into v_contract from public.enterprise_workspace_contracts c
    join public.organizations o on o.id=c.organization_id and o.state='active'
    where c.organization_id=p_org and c.state='active' and (c.valid_until is null or c.valid_until>now());
  if not found then raise exception 'enterprise_workspace_forbidden' using errcode='42501'; end if;
  if p_resources is null or cardinality(p_resources)>3 then
    raise exception 'enterprise_context_invalid' using errcode='22023';
  end if;
  select coalesce(jsonb_agg(jsonb_build_object('kind',r.kind,'title',r.title,'content',r.content)
    order by array_position(p_resources,r.id)),'[]'::jsonb) into v_resources
  from public.enterprise_workspace_resources r where r.organization_id=p_org and r.id=any(p_resources)
    and (v_contract.plan#>'{entitlements,features}')->(case r.kind
      when 'knowledge' then 'companyKnowledge' when 'agent' then 'workspaceAgents' when 'assistant' then 'customAssistants'
      else 'sharedResources' end)='true'::jsonb;
  if v_contract.plan#>'{entitlements,features,fileUploads}'='true'::jsonb then
    select v_resources || coalesce(jsonb_agg(jsonb_build_object('kind','file','title',f.file_name,
      'content',case when char_length(f.extracted_text)>12000 then
        left(f.extracted_text,12000)||E'\n[Only the first 12,000 characters of this file are included.]'
        else f.extracted_text end) order by array_position(p_resources,f.id)),'[]'::jsonb)
      into v_resources from public.enterprise_workspace_files f
      where f.organization_id=p_org and f.id=any(p_resources) and f.state='ready';
  end if;
  if jsonb_array_length(v_resources)<>cardinality(p_resources) then
    raise exception 'enterprise_resource_forbidden' using errcode='42501';
  end if;
  return jsonb_build_object('revision',v_contract.revision,'resources',v_resources);
end;
$$;

commit;
