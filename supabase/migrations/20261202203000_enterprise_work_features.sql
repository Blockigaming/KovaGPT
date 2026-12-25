begin;

-- Custom deterministic UUIDs retain the RFC variant/version bits accepted by
-- the signed Work protocol. A raw md5::uuid does not guarantee those bits.
create function kova_private.enterprise_execution_request_id(p_key text)
returns uuid language sql immutable security invoker set search_path='' as $$
  select (substr(h,1,8)||'-'||substr(h,9,4)||'-8'||substr(h,14,3)||'-'||
    substr('89ab',((get_byte(decode(h,'hex'),8)/16)%4)+1,1)||substr(h,18,3)||'-'||substr(h,21,12))::uuid
    from (select md5(p_key) h) digest
$$;
revoke all on function kova_private.enterprise_execution_request_id(text) from public,anon,authenticated;
grant execute on function kova_private.enterprise_execution_request_id(text) to service_role;

create index enterprise_usage_work_feature on public.enterprise_workspace_usage
  (organization_id,model,(execution_context->>'workRunId')) where execution_context ? 'workRunId';

-- Signed runner callbacks derive workspace authority from the durable step.
-- Feature quantities never come from a browser header or generated tool input.
create function public.enterprise_work_feature(
  p_runner uuid,p_build text,p_actor uuid,p_run uuid,p_step uuid,p_epoch bigint,p_input_hash text,
  p_feature text,p_operation text,p_phase text,p_reservation uuid default null,p_units jsonb default null
) returns jsonb language plpgsql security invoker set search_path='' as $$
declare
  run public.work_execution_runs%rowtype;
  usage public.enterprise_workspace_usage%rowtype;
  org uuid;
  scope jsonb;
  work_scope jsonb;
  expected uuid;
  units jsonb;
  approved jsonb;
  counted_once boolean:=p_feature='autonomousCoding';
  now_ms numeric:=extract(epoch from clock_timestamp())*1000;
  settled boolean;
begin
  if p_runner is null or p_actor is null or p_run is null or p_step is null or p_epoch is null or p_epoch<1
    or coalesce(p_build,'')!~'^[a-f0-9]{40,64}$' or coalesce(p_input_hash,'')!~'^[a-f0-9]{64}$'
    or p_phase is null or p_phase not in ('admit','check','finish')
    or p_feature is null or p_feature not in ('autonomousCoding','plugins','cloudBrowser','computerUse')
    or (p_operation is not null and p_operation!~'^[a-z0-9_-]{1,64}$') then
    raise exception 'work_enterprise_feature_invalid' using errcode='22023';
  end if;
  units:=case p_feature when 'autonomousCoding' then '{"codingRuns":1}'::jsonb
    when 'plugins' then '{"pluginCalls":1}'::jsonb
    when 'cloudBrowser' then '{"cloudBrowserSeconds":30}'::jsonb
    when 'computerUse' then '{"computerUseSeconds":30}'::jsonb end;
  expected:=kova_private.enterprise_execution_request_id('enterprise-work-feature:'||p_run::text||':'||p_feature||':'||p_step::text);
  if p_phase<>'admit' and (p_reservation is null or
    (p_reservation is distinct from expected and not (counted_once and p_phase='check'))) then
    raise exception 'work_enterprise_feature_binding' using errcode='42501';
  end if;
  perform kova_private.lock_organization_accounts(array[p_actor]);
  select * into run from public.work_execution_runs where id=p_run and owner_id=p_actor for update;
  org:=(run.state#>>'{request,organizationId}')::uuid;
  if not found or org is null or run.state->>'runnerId' is distinct from p_runner::text
    or run.state->>'runnerBuild' is distinct from p_build then
    raise exception 'work_enterprise_feature_binding' using errcode='42501';
  end if;
  select * into usage from public.enterprise_workspace_usage
    where organization_id=org and request_id=case when p_phase='check' then p_reservation else expected end
      and member_id=p_actor for update;
  if p_phase='finish' then
    -- A receipt may arrive after the lease, account or contract was revoked.
    -- Its original persisted scope remains the only settlement authority.
    if not found or usage.model is distinct from 'enterprise-feature:'||p_feature
      or usage.execution_context->>'workRunId' is distinct from p_run::text
      or usage.execution_context->>'stepId' is distinct from p_step::text
      or (usage.execution_context->>'epoch')::bigint is distinct from p_epoch
      or usage.execution_context->>'inputHash' is distinct from p_input_hash
      or usage.execution_context->>'operationId' is distinct from p_operation
      or usage.execution_context->>'runnerId' is distinct from p_runner::text
      or usage.execution_context->>'runnerBuild' is distinct from p_build then
      raise exception 'work_enterprise_feature_binding' using errcode='42501';
    end if;
    settled:=public.finish_enterprise_feature_usage(p_actor,org,expected,p_units,case when p_units is null then null else 0 end);
    return jsonb_build_object('settled',settled,'reservationId',expected);
  end if;
  if run.status<>'running' or (run.state->>'epoch')::bigint is distinct from p_epoch
    or run.state#>>'{step,id}' is distinct from p_step::text
    or (run.state#>>'{step,epoch}')::bigint is distinct from p_epoch
    or run.state#>>'{step,inputHash}' is distinct from p_input_hash
    or coalesce((run.state#>>'{lease,expiresAt}')::numeric,0)<=now_ms
    or coalesce((run.state->>'deadline')::numeric,0)<=now_ms
    or run.state#>'{step,input,enterpriseScope}' is distinct from run.state->'enterpriseScope' then
    raise exception 'work_enterprise_feature_binding' using errcode='42501';
  end if;
  if exists(select 1 from public.banned_users where user_id=p_actor)
    or exists(select 1 from public.account_deletion_fences where user_id=p_actor)
    or exists(select 1 from public.user_preferences where user_id=p_actor and
      (jsonb_typeof(settings)<>'object' or coalesce(settings->>'lockdown_mode','false')<>'false'))
    or exists(select 1 from public.feature_flags where name='chat' and enabled=false) then
    raise exception 'work_enterprise_feature_unavailable' using errcode='42501';
  end if;
  if p_feature in ('plugins','cloudBrowser','computerUse') then
    if run.state#>>'{approval,status}' is distinct from 'consumed'
      or run.state#>>'{approval,id}' is distinct from run.state#>>'{effect,id}'
      or run.state#>>'{effect,status}' is distinct from 'started'
      or coalesce((run.state#>>'{approval,expiresAt}')::numeric,0)<=now_ms
      or run.state#>>'{approval,canonicalInput}' is distinct from run.state#>>'{step,input,approval,canonicalInput}' then
      raise exception 'work_enterprise_approval_required' using errcode='42501';
    end if;
    approved:=(run.state#>>'{approval,canonicalInput}')::jsonb;
    if p_feature='plugins' then
      if p_operation is null or approved->>'operationId' is distinct from p_operation
        or run.state#>>'{approval,action}'='browser_interact' then
        raise exception 'work_enterprise_plugin_binding' using errcode='42501';
      end if;
    elsif p_operation is not null or run.state#>>'{approval,action}' is distinct from 'browser_interact'
      or approved->>'operation' not in ('navigate','snapshot','click','scroll')
      or (p_feature='computerUse' and approved->>'operation' not in ('click','scroll')) then
      raise exception 'work_enterprise_browser_binding' using errcode='42501';
    end if;
  elsif p_operation is not null then raise exception 'work_enterprise_feature_invalid' using errcode='22023';
  end if;
  work_scope:=public.read_enterprise_execution_scope(p_actor,org,'work');
  scope:=public.read_enterprise_execution_scope(p_actor,org,p_feature,p_operation);
  if (scope->>'revision')::bigint is distinct from (run.state#>>'{enterpriseScope,revision}')::bigint then
    raise exception 'enterprise_contract_changed' using errcode='40001';
  end if;
  if p_phase='check' then
    if usage.request_id is null or usage.model is distinct from 'enterprise-feature:'||p_feature
      or usage.execution_context->>'workRunId' is distinct from p_run::text
      or usage.state not in ('reserved','settled') or usage.dispatched_at is null
      or exists(select 1 from jsonb_each_text(usage.feature_units) e where e.value::numeric<=0)
      or (counted_once and p_reservation<>expected and (usage.state<>'settled' or usage.feature_units<>units))
      or (not counted_once and (usage.execution_context->>'inputHash' is distinct from p_input_hash
        or usage.execution_context->>'operationId' is distinct from p_operation)) then
      raise exception 'work_enterprise_feature_binding' using errcode='42501';
    end if;
    return jsonb_build_object('allowed',true,'reservationId',usage.request_id);
  end if;
  if usage.request_id is not null then
    if counted_once and usage.model='enterprise-feature:'||p_feature and usage.state='settled'
      and usage.feature_units=units and usage.execution_context->>'workRunId'=p_run::text then
      return jsonb_build_object('allowed',true,'alreadyCounted',true,'reservationId',expected,'runId',p_run,'feature',p_feature,'units',units);
    end if;
    raise exception 'work_enterprise_feature_already_dispatched' using errcode='40001';
  end if;
  if counted_once then
    -- A run pays for coding once. Known-unused attempts remain auditable zero
    -- receipts and a later step may reserve its own immutable attempt identity.
    select u.* into usage from public.enterprise_workspace_usage u where u.organization_id=org
      and u.member_id=p_actor and u.model='enterprise-feature:'||p_feature
      and u.execution_context ? 'workRunId' and u.execution_context->>'workRunId'=p_run::text
      and (u.state<>'settled' or u.feature_units=units) limit 1 for update;
    if found then
      if usage.state='settled' and usage.feature_units=units then
        return jsonb_build_object('allowed',true,'alreadyCounted',true,'reservationId',usage.request_id,'runId',p_run,'feature',p_feature,'units',units);
      end if;
      raise exception 'work_enterprise_feature_pending' using errcode='40001';
    end if;
  end if;
  perform public.reserve_enterprise_execution(p_actor,org,expected,(scope->>'revision')::bigint,p_feature,units,0,p_operation);
  update public.enterprise_workspace_usage set execution_context=execution_context||jsonb_strip_nulls(jsonb_build_object(
    'workRunId',p_run,'stepId',p_step,'epoch',p_epoch,'inputHash',p_input_hash,'operationId',p_operation,
    'runnerId',p_runner,'runnerBuild',p_build)) where organization_id=org and request_id=expected;
  if not public.dispatch_enterprise_feature_usage(p_actor,org,expected,(scope->>'revision')::bigint) then
    raise exception 'work_enterprise_feature_already_dispatched' using errcode='40001';
  end if;
  return jsonb_build_object('allowed',true,'alreadyCounted',false,'reservationId',expected,'runId',p_run,'feature',p_feature,'units',units);
end;
$$;
revoke all on function public.enterprise_work_feature(uuid,text,uuid,uuid,uuid,bigint,text,text,text,text,uuid,jsonb) from public,anon,authenticated;
grant execute on function public.enterprise_work_feature(uuid,text,uuid,uuid,uuid,bigint,text,text,text,text,uuid,jsonb) to service_role;

create function public.admit_enterprise_work_browser_owner(
  p_owner uuid,p_run uuid,p_session uuid,p_run_revision bigint,p_sequence bigint,p_operation text
) returns jsonb language plpgsql security invoker set search_path='' as $$
declare run public.work_execution_runs%rowtype; org uuid; scope jsonb; admission jsonb;
  feature text; v_usage_request uuid; units jsonb;
begin
  if p_operation is null or p_operation not in ('open','navigate','snapshot','click','fill','press','scroll') then
    raise exception 'work_enterprise_browser_invalid' using errcode='22023';
  end if;
  perform kova_private.lock_organization_accounts(array[p_owner]);
  select * into run from public.work_execution_runs where id=p_run and owner_id=p_owner for update;
  org:=(run.state#>>'{request,organizationId}')::uuid;
  if not found or org is null then raise exception 'work_enterprise_browser_binding' using errcode='42501'; end if;
  scope:=public.read_enterprise_execution_scope(p_owner,org,'work');
  if (scope->>'revision')::bigint is distinct from (run.state#>>'{enterpriseScope,revision}')::bigint then
    raise exception 'enterprise_contract_changed' using errcode='40001';
  end if;
  admission:=public.admit_work_browser_owner(p_owner,p_run,p_session,p_run_revision,p_sequence,p_operation);
  for feature in select unnest(case when p_operation in ('click','fill','press','scroll')
    then array['cloudBrowser','computerUse'] else array['cloudBrowser'] end) loop
    units:=case feature when 'cloudBrowser' then '{"cloudBrowserSeconds":30}'::jsonb else '{"computerUseSeconds":30}'::jsonb end;
    v_usage_request:=kova_private.enterprise_execution_request_id('enterprise-owner-browser:'||p_run::text||':'||p_session::text||':'||(admission->>'sequence')||':'||feature);
    perform public.reserve_enterprise_execution(p_owner,org,v_usage_request,(scope->>'revision')::bigint,feature,units,0);
    update public.enterprise_workspace_usage set execution_context=jsonb_build_object('workRunId',p_run,
      'browserSessionId',p_session,'browserSequence',(admission->>'sequence')::bigint,'browserOperation',p_operation)
      where organization_id=org and request_id=v_usage_request;
    if not public.dispatch_enterprise_feature_usage(p_owner,org,v_usage_request,(scope->>'revision')::bigint) then
      raise exception 'work_enterprise_browser_already_dispatched' using errcode='40001';
    end if;
  end loop;
  return admission;
end;
$$;

create function public.check_enterprise_work_browser_owner(p_owner uuid,p_run uuid,p_session uuid,p_sequence bigint)
returns boolean language plpgsql security invoker set search_path='' as $$
declare run public.work_execution_runs%rowtype; session public.work_browser_sessions%rowtype;
  org uuid; scope jsonb; feature text; v_usage_request uuid; usage public.enterprise_workspace_usage%rowtype;
begin
  perform kova_private.lock_organization_accounts(array[p_owner]);
  select * into run from public.work_execution_runs where id=p_run and owner_id=p_owner for share;
  org:=(run.state#>>'{request,organizationId}')::uuid;
  if not found or org is null then raise exception 'work_enterprise_browser_binding' using errcode='42501'; end if;
  select * into session from public.work_browser_sessions where id=p_session and owner_id=p_owner and run_id=p_run for share;
  if not found or session.sequence is distinct from p_sequence then
    raise exception 'work_enterprise_browser_binding' using errcode='42501';
  end if;
  if session.operation='close' then return true; end if;
  scope:=public.read_enterprise_execution_scope(p_owner,org,'work');
  if (scope->>'revision')::bigint is distinct from (run.state#>>'{enterpriseScope,revision}')::bigint then
    raise exception 'enterprise_contract_changed' using errcode='40001';
  end if;
  for feature in select unnest(case when session.operation in ('click','fill','press','scroll')
    then array['cloudBrowser','computerUse'] else array['cloudBrowser'] end) loop
    perform public.read_enterprise_execution_scope(p_owner,org,feature);
    if session.operation in ('takeover','release') then continue; end if;
    v_usage_request:=kova_private.enterprise_execution_request_id('enterprise-owner-browser:'||p_run::text||':'||p_session::text||':'||p_sequence::text||':'||feature);
    select u.* into usage from public.enterprise_workspace_usage u
      where u.organization_id=org and u.member_id=p_owner and u.request_id=v_usage_request;
    if not found or usage.model is distinct from 'enterprise-feature:'||feature or usage.dispatched_at is null
      or usage.state not in ('reserved','settled') or usage.execution_context->>'workRunId' is distinct from p_run::text
      or usage.execution_context->>'browserSessionId' is distinct from p_session::text
      or (usage.execution_context->>'browserSequence')::bigint is distinct from p_sequence
      or exists(select 1 from jsonb_each_text(usage.feature_units) e where e.value::numeric<=0) then
      raise exception 'work_enterprise_browser_not_admitted' using errcode='42501';
    end if;
  end loop;
  return true;
end;
$$;

create function public.finish_enterprise_work_browser_owner(p_owner uuid,p_run uuid,p_session uuid,p_sequence bigint,p_seconds integer)
returns boolean language plpgsql security invoker set search_path='' as $$
declare org uuid; feature text; v_usage_request uuid;
  original public.enterprise_workspace_usage%rowtype; units jsonb; finished boolean:=true;
begin
  if p_seconds is not null and p_seconds not between 0 and 30 then
    raise exception 'work_enterprise_browser_duration_invalid' using errcode='22023';
  end if;
  select (state#>>'{request,organizationId}')::uuid into org from public.work_execution_runs where id=p_run and owner_id=p_owner;
  v_usage_request:=kova_private.enterprise_execution_request_id('enterprise-owner-browser:'||p_run::text||':'||p_session::text||':'||p_sequence::text||':cloudBrowser');
  select u.* into original from public.enterprise_workspace_usage u
    where u.organization_id=org and u.member_id=p_owner and u.request_id=v_usage_request for update;
  if not found or original.execution_context->>'workRunId' is distinct from p_run::text
    or original.execution_context->>'browserSessionId' is distinct from p_session::text
    or (original.execution_context->>'browserSequence')::bigint is distinct from p_sequence then
    raise exception 'work_enterprise_browser_binding' using errcode='42501';
  end if;
  for feature in select unnest(case when original.execution_context->>'browserOperation' in ('click','fill','press','scroll')
    then array['cloudBrowser','computerUse'] else array['cloudBrowser'] end) loop
    v_usage_request:=kova_private.enterprise_execution_request_id('enterprise-owner-browser:'||p_run::text||':'||p_session::text||':'||p_sequence::text||':'||feature);
    units:=case when p_seconds is null then null else jsonb_build_object(case when feature='cloudBrowser'
      then 'cloudBrowserSeconds' else 'computerUseSeconds' end,p_seconds) end;
    if not public.finish_enterprise_feature_usage(p_owner,org,v_usage_request,units,case when p_seconds is null then null else 0 end) then finished:=false; end if;
  end loop;
  return finished;
end;
$$;
revoke all on function public.admit_enterprise_work_browser_owner(uuid,uuid,uuid,bigint,bigint,text),
  public.check_enterprise_work_browser_owner(uuid,uuid,uuid,bigint),
  public.finish_enterprise_work_browser_owner(uuid,uuid,uuid,bigint,integer) from public,anon,authenticated;
grant execute on function public.admit_enterprise_work_browser_owner(uuid,uuid,uuid,bigint,bigint,text),
  public.check_enterprise_work_browser_owner(uuid,uuid,uuid,bigint),
  public.finish_enterprise_work_browser_owner(uuid,uuid,uuid,bigint,integer) to service_role;

commit;
