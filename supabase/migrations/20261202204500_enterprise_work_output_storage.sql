begin;

alter table public.enterprise_workspace_files drop constraint enterprise_workspace_files_size_bytes_check;
alter table public.enterprise_workspace_files add constraint enterprise_workspace_files_size_bytes_check
  check(size_bytes between 1 and 10485760);
create table public.enterprise_work_outputs (
  id uuid primary key references public.enterprise_workspace_files(id),
  organization_id uuid not null references public.enterprise_workspace_contracts(organization_id),
  owner_id uuid not null,
  run_id uuid not null references public.work_execution_runs(id),
  artifact_id uuid not null,
  epoch bigint not null check(epoch>0),
  step_id uuid not null,
  input_hash text not null check(input_hash ~ '^[a-f0-9]{64}$'),
  sha256 text not null check(sha256 ~ '^[a-f0-9]{64}$'),
  size_bytes bigint not null check(size_bytes between 1 and 10485760),
  mime_type text not null,
  unique(run_id,artifact_id)
);
create index enterprise_work_output_owner on public.enterprise_work_outputs(owner_id,organization_id,id);
alter table public.enterprise_work_outputs enable row level security;
revoke all on public.enterprise_work_outputs from public,anon,authenticated;
grant select,insert,update,delete on public.enterprise_work_outputs to service_role;

create function kova_private.enterprise_work_output_scope(
  p_owner uuid,p_run uuid,p_epoch bigint,p_receipt_epoch bigint,p_step uuid,p_input_hash text
) returns jsonb language plpgsql security invoker set search_path='' as $$
declare run_state jsonb; org uuid; scope jsonb;
begin
  select r.state into run_state from public.work_execution_runs r where r.id=p_run and r.owner_id=p_owner;
  org:=(run_state#>>'{request,organizationId}')::uuid;
  if org is null or not public.assert_work_execution_lease(p_owner,p_run,p_epoch,(run_state->>'runnerId')::uuid) then
    raise exception 'work_output_lease_stale' using errcode='42501';
  end if;
  perform 1 from public.organizations where id=org and state='active' for update;
  if not found then raise exception 'enterprise_workspace_forbidden' using errcode='42501'; end if;
  perform 1 from public.enterprise_workspace_contracts where organization_id=org for share;
  select r.state into run_state from public.work_execution_runs r where r.id=p_run and r.owner_id=p_owner for update;
  scope:=public.read_enterprise_execution_scope(p_owner,org,'work');
  if (run_state#>>'{enterpriseScope,revision}')::bigint is distinct from (scope->>'revision')::bigint
    or run_state#>>'{enterpriseScope,organizationId}' is distinct from org::text
    or run_state->>'status'<>'running' or (run_state->>'epoch')::bigint is distinct from p_epoch
    or coalesce((run_state#>>'{lease,expiresAt}')::numeric,0)<=extract(epoch from clock_timestamp())*1000
    or not coalesce(run_state->'stepIds' ? p_step::text,false)
    or run_state#>>'{step,id}' is distinct from p_step::text
    or run_state#>>'{step,inputHash}' is distinct from p_input_hash
    or (run_state#>>'{step,epoch}')::bigint is distinct from p_receipt_epoch
    or not exists(select 1 from public.enterprise_workspace_usage u where u.organization_id=org
      and u.request_id=p_step and u.member_id=p_owner and u.state='settled'
      and u.execution_context->>'workRunId'=p_run::text
      and u.execution_context->>'stepId'=p_step::text
      and (u.execution_context->>'epoch')::bigint=p_receipt_epoch
      and coalesce(u.execution_context->>'receiptHash','') ~ '^[a-f0-9]{64}$') then
    raise exception 'work_output_provenance_invalid' using errcode='42501';
  end if;
  return scope;
end;
$$;

create function public.reserve_enterprise_work_output(
  p_owner_id uuid,p_run_id uuid,p_epoch bigint,p_receipt_epoch bigint,p_step_id uuid,p_input_hash text,
  p_artifact_id uuid,p_sha256 text,p_size_bytes bigint,p_mime_type text,p_file_name text
) returns jsonb language plpgsql security invoker set search_path='' as $$
declare scope jsonb; org uuid; existing public.enterprise_work_outputs%rowtype;
  item public.enterprise_workspace_files%rowtype; capacity jsonb; used bigint;
  file_id uuid:=gen_random_uuid(); generation uuid:=gen_random_uuid();
begin
  if p_artifact_id is null or coalesce(p_sha256,'')!~'^[a-f0-9]{64}$'
    or p_size_bytes is null or p_size_bytes not between 1 and 10485760
    or char_length(coalesce(p_file_name,'')) not between 1 and 200 or p_file_name ~ '[[:cntrl:]/\\]'
    or p_mime_type is null or p_mime_type not in ('text/plain','text/csv','text/markdown','application/json',
      'application/pdf','image/png','image/jpeg','application/vnd.openxmlformats-officedocument.wordprocessingml.document',
      'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet','application/vnd.openxmlformats-officedocument.presentationml.presentation') then
    raise exception 'work_output_invalid' using errcode='22023';
  end if;
  scope:=kova_private.enterprise_work_output_scope(p_owner_id,p_run_id,p_epoch,p_receipt_epoch,p_step_id,p_input_hash);
  org:=(scope->>'organizationId')::uuid;
  select * into existing from public.enterprise_work_outputs where run_id=p_run_id and artifact_id=p_artifact_id;
  if found then
    if existing.organization_id<>org or existing.owner_id<>p_owner_id or existing.epoch<>p_receipt_epoch
      or existing.step_id<>p_step_id or existing.input_hash<>p_input_hash or existing.sha256<>p_sha256
      or existing.size_bytes<>p_size_bytes or existing.mime_type<>p_mime_type then
      raise exception 'work_output_idempotency_conflict' using errcode='40001';
    end if;
    select * into item from public.enterprise_workspace_files where id=existing.id;
    if item.state not in ('pending','ready') or item.source<>'work' or item.file_name<>p_file_name then
      raise exception 'work_output_idempotency_conflict' using errcode='40001';
    end if;
    return to_jsonb(item)-'extracted_text';
  end if;
  capacity:=scope#>'{entitlements,limits,storageBytes}';
  if jsonb_typeof(capacity) is distinct from 'number' then
    raise exception 'enterprise_storage_not_entitled' using errcode='42501';
  end if;
  select coalesce(sum(size_bytes+octet_length(extracted_text)),0) into used
    from public.enterprise_workspace_files where organization_id=org and state<>'deleted';
  select used+coalesce(sum(octet_length(title)::bigint+octet_length(content)),0) into used
    from public.enterprise_workspace_resources where organization_id=org;
  if used+p_size_bytes>(capacity#>>'{}')::bigint or
    (select count(*) from public.enterprise_workspace_files where organization_id=org and state<>'deleted')>=1000 then
    raise exception 'enterprise_storage_limit' using errcode='54000';
  end if;
  insert into public.enterprise_workspace_files(id,organization_id,owner_id,request_id,generation,contract_revision,
    storage_path,file_name,mime_type,size_bytes,sha256,source)
    values(file_id,org,p_owner_id,p_step_id,generation,(scope->>'revision')::bigint,
      'enterprise/'||org::text||'/'||generation::text||'.artifact',p_file_name,p_mime_type,p_size_bytes,p_sha256,'work') returning * into item;
  insert into public.enterprise_work_outputs(id,organization_id,owner_id,run_id,artifact_id,epoch,step_id,input_hash,sha256,size_bytes,mime_type)
    values(file_id,org,p_owner_id,p_run_id,p_artifact_id,p_receipt_epoch,p_step_id,p_input_hash,p_sha256,p_size_bytes,p_mime_type);
  return to_jsonb(item)-'extracted_text';
end;
$$;

-- One external write attempt owns the immutable path. An interrupted attempt
-- cannot be retried blindly or have its capacity released while it may finish.
create function public.claim_enterprise_work_output_write(p_actor uuid,p_id uuid,p_epoch bigint,p_attempt uuid)
returns jsonb language plpgsql security invoker set search_path='' as $$
declare binding public.enterprise_work_outputs%rowtype; item public.enterprise_workspace_files%rowtype;
begin
  select * into binding from public.enterprise_work_outputs where id=p_id and owner_id=p_actor;
  if not found then raise exception 'work_output_missing' using errcode='P0002'; end if;
  perform kova_private.enterprise_work_output_scope(p_actor,binding.run_id,p_epoch,binding.epoch,binding.step_id,binding.input_hash);
  select * into item from public.enterprise_workspace_files where id=p_id for update;
  return kova_private.claim_enterprise_storage_write(p_actor,p_id,item.generation,p_attempt,'work');
end;
$$;

-- Storage receipts can arrive after cancellation, membership revocation, or
-- retirement. Binding the exact attempt allows safe reconciliation without
-- admitting new writes or resolving a newer attempt with an older response.
create function public.finish_enterprise_work_output_write(p_actor uuid,p_id uuid,p_generation uuid,p_attempt uuid,p_outcome text)
returns boolean language sql security invoker set search_path='' as $$
  select kova_private.finish_enterprise_storage_write(p_actor,p_id,p_generation,p_attempt,p_outcome,'work');
$$;

create function public.publish_enterprise_work_output(
  p_owner_id uuid,p_run_id uuid,p_epoch bigint,p_receipt_epoch bigint,p_step_id uuid,p_input_hash text,
  p_artifact_id uuid,p_sha256 text,p_size_bytes bigint,p_mime_type text,p_file_id uuid
) returns jsonb language plpgsql security invoker set search_path='' as $$
declare scope jsonb; item public.enterprise_workspace_files%rowtype; binding public.enterprise_work_outputs%rowtype;
begin
  scope:=kova_private.enterprise_work_output_scope(p_owner_id,p_run_id,p_epoch,p_receipt_epoch,p_step_id,p_input_hash);
  select * into binding from public.enterprise_work_outputs where id=p_file_id and owner_id=p_owner_id and run_id=p_run_id;
  select * into item from public.enterprise_workspace_files where id=p_file_id for update;
  if binding.id is null or item.id is null or binding.organization_id::text<>scope->>'organizationId'
    or binding.artifact_id is distinct from p_artifact_id or binding.epoch is distinct from p_receipt_epoch or binding.step_id is distinct from p_step_id
    or binding.input_hash is distinct from p_input_hash or binding.sha256 is distinct from p_sha256 or binding.size_bytes is distinct from p_size_bytes
    or binding.mime_type is distinct from p_mime_type or item.source<>'work' or item.state not in ('pending','ready')
    or item.storage_write_state<>'confirmed'
    or item.organization_id<>binding.organization_id or item.owner_id<>p_owner_id or item.request_id<>p_step_id
    or item.sha256 is distinct from p_sha256 or item.size_bytes is distinct from p_size_bytes or item.mime_type is distinct from p_mime_type then
    raise exception 'work_output_provenance_invalid' using errcode='42501';
  end if;
  if item.state='pending' then
    update public.enterprise_workspace_files set state='ready',updated_at=now() where id=p_file_id;
    insert into public.organization_audit_events(organization_id,actor_user_id,action,details)
      values(binding.organization_id,p_owner_id,'enterpriseWorkOutput',jsonb_build_object('runId',p_run_id,'fileId',p_file_id));
  end if;
  return jsonb_build_object('id',p_file_id,'kind','enterpriseFile');
end;
$$;

create function public.access_enterprise_work_output(p_actor uuid,p_id uuid,p_operation text default 'read')
returns jsonb language plpgsql security invoker set search_path='' as $$
declare binding public.enterprise_work_outputs%rowtype; item public.enterprise_workspace_files%rowtype;
begin
  if p_operation is null or p_operation not in ('read','retire','deleted') then
    raise exception 'work_output_invalid' using errcode='22023';
  end if;
  select * into binding from public.enterprise_work_outputs where id=p_id and owner_id=p_actor;
  if not found then raise exception 'work_output_missing' using errcode='P0002'; end if;
  perform kova_private.lock_organization_accounts(array[p_actor]);
  perform 1 from public.organizations where id=binding.organization_id and state='active' for update;
  if not found then raise exception 'enterprise_workspace_forbidden' using errcode='42501'; end if;
  perform public.read_enterprise_execution_scope(p_actor,binding.organization_id,'work');
  select * into item from public.enterprise_workspace_files where id=p_id for update;
  if not found or item.source<>'work' or item.owner_id<>p_actor or item.organization_id<>binding.organization_id
    or item.request_id<>binding.step_id or item.sha256<>binding.sha256 or item.size_bytes<>binding.size_bytes
    or item.mime_type<>binding.mime_type or not exists(select 1 from public.work_execution_runs r
      where r.id=binding.run_id and r.owner_id=p_actor and r.state#>>'{request,organizationId}'=binding.organization_id::text) then
    raise exception 'work_output_provenance_invalid' using errcode='42501';
  end if;
  if p_operation='read' then
    if item.state<>'ready' then raise exception 'work_output_missing' using errcode='P0002'; end if;
  elsif p_operation='retire' then
    if item.state<>'deleted' then
      update public.enterprise_workspace_files set state='deleting',updated_at=now() where id=p_id;
    end if;
  else
    if item.state not in ('deleting','deleted') then raise exception 'work_output_cleanup_invalid' using errcode='40001'; end if;
    if item.storage_write_state='inflight' then raise exception 'work_output_write_unresolved' using errcode='40001'; end if;
    update public.enterprise_workspace_files set state='deleted',extracted_text='',updated_at=now() where id=p_id;
  end if;
  select * into item from public.enterprise_workspace_files where id=p_id;
  return to_jsonb(item)-'extracted_text';
end;
$$;

-- Failed transfers remain visible to their owner for explicit cleanup. They
-- still consume shared capacity until Storage confirms removal.
create function public.list_enterprise_work_outputs(p_actor uuid,p_run uuid)
returns jsonb language plpgsql security invoker set search_path='' as $$
declare org uuid; outputs jsonb;
begin
  select (r.state#>>'{request,organizationId}')::uuid into org
    from public.work_execution_runs r where r.id=p_run and r.owner_id=p_actor;
  if org is null then raise exception 'work_output_missing' using errcode='P0002'; end if;
  perform kova_private.lock_organization_accounts(array[p_actor]);
  perform 1 from public.organizations where id=org and state='active' for update;
  if not found then raise exception 'enterprise_workspace_forbidden' using errcode='42501'; end if;
  perform public.read_enterprise_execution_scope(p_actor,org,'work');
  select coalesce(jsonb_agg(jsonb_build_object('kind','enterpriseFile','id',f.id,
      'fileName',f.file_name,'state',f.state,'bytes',f.size_bytes) order by f.created_at,f.id),'[]'::jsonb)
    into outputs from public.enterprise_work_outputs o
    join public.enterprise_workspace_files f on f.id=o.id
    where o.run_id=p_run and o.owner_id=p_actor and o.organization_id=org
      and f.owner_id=p_actor and f.organization_id=org and f.source='work'
      and f.state in ('pending','ready','deleting') and f.request_id=o.step_id
      and f.sha256=o.sha256 and f.size_bytes=o.size_bytes and f.mime_type=o.mime_type;
  return jsonb_build_object('outputs',outputs);
end;
$$;

-- General shared-file APIs cannot bypass the owner-bound Work output policy.
do $$
declare definition text; original text;
begin
  select pg_get_functiondef('public.access_enterprise_file(uuid,uuid,uuid,uuid,text)'::regprocedure) into original;
  definition:=replace(original,
    'where organization_id=p_org and (state=''ready'' or (owner_id=p_actor and state in (''pending'',''deleting'')))',
    'where organization_id=p_org and source=''upload'' and (state=''ready'' or (owner_id=p_actor and state in (''pending'',''deleting'')))');
  definition:=replace(definition,
    'if not found then raise exception ''enterprise_file_missing''',
    'if not found or item.source<>''upload'' then raise exception ''enterprise_file_missing''');
  if definition=original or position('source=''upload''' in definition)=0 or position('item.source<>''upload''' in definition)=0 then
    raise exception 'enterprise_work_file_scope_migration_drift';
  end if;
  execute definition;
  select pg_get_functiondef('public.read_enterprise_inference_context(uuid,uuid,uuid[])'::regprocedure) into original;
  definition:=replace(original,
    'where f.organization_id=p_org and f.id=any(p_resources) and f.state=''ready''',
    'where f.organization_id=p_org and f.id=any(p_resources) and f.state=''ready'' and f.source=''upload''');
  if definition=original then raise exception 'enterprise_work_context_migration_drift'; end if;
  execute definition;
end;
$$;

-- Preserve every existing Work revision, account, immutable-input and output
-- proof check while allowing only the organization-bound output kind for an
-- Enterprise run. Personal runs still require their canonical Library binding.
do $migration$
declare definition text; original text; previous text; replacement text;
begin
  select pg_get_functiondef('public.commit_work_execution(uuid,uuid,uuid,text,bigint,jsonb,timestamp with time zone,integer)'::regprocedure) into original;
  previous:=$old$      if v_output->>'kind' is distinct from 'library' or not exists(select 1 from public.user_library_items where id=(v_output->>'id')::uuid and user_id=p_owner_id) then
        raise exception 'work_output_not_owned' using errcode='42501';
      end if;
      if not exists(select 1 from public.work_execution_outputs o join public.project_files f on f.id=o.project_file_id
        join public.projects p on p.id=f.project_id join public.project_members m on m.project_id=p.id and m.user_id=p_owner_id
        where o.id=(v_output->>'id')::uuid and o.run_id=p_run_id and o.owner_id=p_owner_id and f.status='ready'
          and f.content_sha256=o.sha256 and p.deletion_requested_at is null) then
        raise exception 'work_output_provenance_unavailable' using errcode='42501';
      end if;$old$;
  replacement:=$new$      if p_state#>>'{request,organizationId}' is not null then
        perform public.read_enterprise_execution_scope(p_owner_id,(p_state#>>'{request,organizationId}')::uuid,'work');
        if v_output->>'kind' is distinct from 'enterpriseFile' or not exists(
          select 1 from public.enterprise_work_outputs o join public.enterprise_workspace_files f on f.id=o.id
          where o.id=(v_output->>'id')::uuid and o.owner_id=p_owner_id and o.run_id=p_run_id
            and o.organization_id::text=p_state#>>'{request,organizationId}' and f.organization_id=o.organization_id
            and f.owner_id=p_owner_id and f.source='work' and f.state='ready' and f.request_id=o.step_id
            and f.sha256=o.sha256 and f.size_bytes=o.size_bytes and f.mime_type=o.mime_type
            and coalesce(p_state->'stepIds' ? o.step_id::text,false)) then
          raise exception 'work_output_provenance_unavailable' using errcode='42501';
        end if;
      else
$new$||previous||E'\n      end if;';
  definition:=replace(original,previous,replacement);
  if definition=original or position('enterpriseFile' in definition)=0 then
    raise exception 'enterprise_work_completion_migration_drift';
  end if;
  execute definition;
end;
$migration$;

revoke all on function kova_private.enterprise_work_output_scope(uuid,uuid,bigint,bigint,uuid,text),
  public.reserve_enterprise_work_output(uuid,uuid,bigint,bigint,uuid,text,uuid,text,bigint,text,text),
  public.publish_enterprise_work_output(uuid,uuid,bigint,bigint,uuid,text,uuid,text,bigint,text,uuid),
  public.claim_enterprise_work_output_write(uuid,uuid,bigint,uuid),
  public.finish_enterprise_work_output_write(uuid,uuid,uuid,uuid,text),
  public.access_enterprise_work_output(uuid,uuid,text),
  public.list_enterprise_work_outputs(uuid,uuid) from public,anon,authenticated;
grant execute on function kova_private.enterprise_work_output_scope(uuid,uuid,bigint,bigint,uuid,text),
  public.reserve_enterprise_work_output(uuid,uuid,bigint,bigint,uuid,text,uuid,text,bigint,text,text),
  public.publish_enterprise_work_output(uuid,uuid,bigint,bigint,uuid,text,uuid,text,bigint,text,uuid),
  public.claim_enterprise_work_output_write(uuid,uuid,bigint,uuid),
  public.finish_enterprise_work_output_write(uuid,uuid,uuid,uuid,text),
  public.access_enterprise_work_output(uuid,uuid,text),
  public.list_enterprise_work_outputs(uuid,uuid) to service_role;

commit;
