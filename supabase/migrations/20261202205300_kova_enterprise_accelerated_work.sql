create or replace function public.dispatch_enterprise_work_step(p_actor uuid,p_run uuid,p_step uuid,p_epoch bigint,p_input_hash text)
returns boolean language plpgsql security invoker set search_path='' as $$
declare run public.work_execution_runs%rowtype; org uuid; usage public.enterprise_workspace_usage%rowtype; scope jsonb; acceleration_id uuid; acceleration_scope jsonb;
begin
  perform kova_private.lock_organization_accounts(array[p_actor]);
  select * into run from public.work_execution_runs where id=p_run and owner_id=p_actor for update;
  org:=(run.state#>>'{request,organizationId}')::uuid;
  if not found or org is null or run.status<>'running' or (run.state->>'epoch')::bigint<>p_epoch
    or run.state#>>'{step,id}' is distinct from p_step::text
    or run.state#>>'{step,reservationId}' is distinct from p_step::text
    or run.state#>>'{step,inputHash}' is distinct from p_input_hash
    or coalesce((run.state#>>'{lease,expiresAt}')::numeric,0)<=extract(epoch from clock_timestamp())*1000 then
    raise exception 'work_enterprise_binding_invalid' using errcode='42501';
  end if;
  scope:=public.read_enterprise_execution_scope(p_actor,org,'work');
  if (scope->>'revision')::bigint is distinct from (run.state#>>'{enterpriseScope,revision}')::bigint
    or not public.dispatch_enterprise_inference(p_actor,org,p_step) then
    raise exception 'work_enterprise_dispatch_denied' using errcode='40001';
  end if;
  select * into usage from public.enterprise_workspace_usage where organization_id=org and request_id=p_run for update;
  if usage.dispatched_at is null and not public.dispatch_enterprise_feature_usage(p_actor,org,p_run,(scope->>'revision')::bigint) then
    raise exception 'work_enterprise_dispatch_denied' using errcode='40001';
  end if;
  -- acceleratedRuns measures admission of a run to accelerated execution,
  -- once per run, independent of the inference receipts for individual calls.
  if jsonb_typeof(run.state#>'{step,input,specialistWave}')='array' then
    if run.state->'parallelSpecialists' is distinct from 'true'::jsonb then
      raise exception 'work_enterprise_dispatch_denied' using errcode='42501';
    end if;
    acceleration_scope:=public.read_enterprise_execution_scope(p_actor,org,'acceleratedExecution');
    if acceleration_scope->>'revision' is distinct from scope->>'revision' then
      raise exception 'enterprise_contract_changed' using errcode='40001';
    end if;
    acceleration_id:=kova_private.enterprise_execution_request_id('enterprise-work-accelerated:'||p_run::text);
    select * into usage from public.enterprise_workspace_usage where organization_id=org
      and request_id=acceleration_id for update;
    if not found then
      perform public.reserve_enterprise_execution(p_actor,org,acceleration_id,(scope->>'revision')::bigint,
        'acceleratedExecution','{"acceleratedRuns":1}'::jsonb,0);
      if not public.dispatch_enterprise_feature_usage(p_actor,org,acceleration_id,(scope->>'revision')::bigint) then
        raise exception 'work_enterprise_dispatch_denied' using errcode='40001';
      end if;
      if not public.finish_enterprise_feature_usage(p_actor,org,acceleration_id,'{"acceleratedRuns":1}'::jsonb,0) then
        raise exception 'work_enterprise_dispatch_denied' using errcode='40001';
      end if;
    elsif usage.member_id<>p_actor or usage.model<>'enterprise-feature:acceleratedExecution'
      or usage.feature_units<>'{"acceleratedRuns":1}'::jsonb or usage.state<>'settled' then
      raise exception 'work_enterprise_usage_conflict' using errcode='40001';
    end if;
  end if;
  return true;
end;
$$;
