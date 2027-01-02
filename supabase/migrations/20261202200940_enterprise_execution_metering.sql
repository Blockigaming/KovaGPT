begin;

-- Keep all consumption in the existing ledger. A persisted execution binds its
-- admission to the contract and provider scope, including after a worker retry.
alter table public.enterprise_workspace_usage
  add column contract_revision bigint check(contract_revision is null or contract_revision>0),
  add column execution_context jsonb not null default '{}'::jsonb
    check(jsonb_typeof(execution_context)='object' and pg_column_size(execution_context)<=2048),
  add column dispatched_at timestamptz;

create function kova_private.bind_enterprise_usage_revision()
returns trigger language plpgsql security invoker set search_path='' as $$
begin
  if new.contract_revision is null then
    select c.revision into new.contract_revision from public.enterprise_workspace_contracts c
      where c.organization_id=new.organization_id;
  end if;
  return new;
end;
$$;
revoke all on function kova_private.bind_enterprise_usage_revision() from public,anon,authenticated;
create trigger enterprise_usage_bind_revision before insert on public.enterprise_workspace_usage
  for each row execute function kova_private.bind_enterprise_usage_revision();

create function public.read_enterprise_execution_scope(
  p_actor uuid,p_org uuid,p_feature text,p_plugin text default null,p_experimental text default null
) returns jsonb language plpgsql stable security invoker set search_path='' as $$
declare
  contract public.enterprise_workspace_contracts%rowtype;
  member_role text;
  entitlements jsonb;
begin
  if p_actor is null or p_org is null or p_feature is null
    or char_length(p_feature) not between 1 and 80
    or (p_plugin is not null and char_length(p_plugin) not between 1 and 120)
    or (p_experimental is not null and char_length(p_experimental) not between 1 and 120) then
    raise exception 'enterprise_execution_invalid' using errcode='22023';
  end if;
  if not kova_private.auth_account_available(p_actor,true) then
    raise exception 'enterprise_workspace_forbidden' using errcode='42501';
  end if;
  select m.role into member_role from public.organization_members m
    where m.organization_id=p_org and m.user_id=p_actor and m.revoked_at is null;
  if not found then raise exception 'enterprise_workspace_forbidden' using errcode='42501'; end if;
  select c.* into contract from public.enterprise_workspace_contracts c
    join public.organizations o on o.id=c.organization_id and o.state='active'
    where c.organization_id=p_org and c.state='active'
      and (c.valid_until is null or c.valid_until>statement_timestamp());
  if not found then raise exception 'enterprise_workspace_forbidden' using errcode='42501'; end if;
  entitlements:=contract.plan->'entitlements';
  if entitlements#>array['features',p_feature] is distinct from 'true'::jsonb
    or (p_feature='plugins' and p_plugin is null)
    or (p_feature='experimentalFeatures' and p_experimental is null)
    or (p_plugin is not null and (entitlements#>'{features,plugins}' is distinct from 'true'::jsonb
      or not coalesce((entitlements->'pluginIds') ? p_plugin,false)))
    or (p_experimental is not null and (entitlements#>'{features,experimentalFeatures}' is distinct from 'true'::jsonb
      or not coalesce((entitlements->'experimentalKeys') ? p_experimental,false))) then
    raise exception 'enterprise_feature_not_entitled' using errcode='42501';
  end if;
  return jsonb_build_object('organizationId',p_org,'role',member_role,'revision',contract.revision,
    'entitlements',entitlements,'validUntil',contract.valid_until);
end;
$$;

create function public.reserve_enterprise_execution(
  p_actor uuid,p_org uuid,p_req uuid,p_revision bigint,p_feature text,p_units jsonb,p_cost bigint,
  p_plugin text default null,p_experimental text default null
) returns void language plpgsql security invoker set search_path='' as $$
declare scope jsonb;
begin
  -- This call obtains the canonical account -> organization -> contract locks.
  -- Any subsequent failed scope check rolls back the reservation atomically.
  perform public.reserve_enterprise_feature_usage(p_actor,p_org,p_req,p_revision,p_feature,p_units,p_cost);
  scope:=public.read_enterprise_execution_scope(p_actor,p_org,p_feature,p_plugin,p_experimental);
  if (scope->>'revision')::bigint<>p_revision then
    raise exception 'enterprise_contract_changed' using errcode='40001';
  end if;
  update public.enterprise_workspace_usage set contract_revision=p_revision,
    execution_context=jsonb_strip_nulls(jsonb_build_object('pluginId',p_plugin,'experimentalKey',p_experimental))
    where organization_id=p_org and request_id=p_req and member_id=p_actor;
end;
$$;

create function public.dispatch_enterprise_feature_usage(p_actor uuid,p_org uuid,p_req uuid,p_revision bigint)
returns boolean language plpgsql security invoker set search_path='' as $$
declare
  usage public.enterprise_workspace_usage%rowtype;
  contract public.enterprise_workspace_contracts%rowtype;
  scope jsonb;
begin
  perform kova_private.lock_organization_accounts(array[p_actor]);
  perform 1 from public.organizations o where o.id=p_org and o.state='active' for share;
  if not found then raise exception 'enterprise_workspace_forbidden' using errcode='42501'; end if;
  select c.* into contract from public.enterprise_workspace_contracts c
    where c.organization_id=p_org and c.state='active'
      and (c.valid_until is null or c.valid_until>clock_timestamp()) for share;
  if not found then raise exception 'enterprise_workspace_forbidden' using errcode='42501'; end if;
  if p_revision is null or contract.revision<>p_revision then
    raise exception 'enterprise_contract_changed' using errcode='40001';
  end if;
  select u.* into usage from public.enterprise_workspace_usage u
    where u.organization_id=p_org and u.member_id=p_actor and u.request_id=p_req
      and u.model like 'enterprise-feature:%' for update;
  if not found or usage.contract_revision is distinct from p_revision
    or usage.state<>'reserved' or usage.dispatched_at is not null then return false; end if;
  scope:=public.read_enterprise_execution_scope(p_actor,p_org,
    substr(usage.model,length('enterprise-feature:')+1),
    usage.execution_context->>'pluginId',usage.execution_context->>'experimentalKey');
  if usage.overage_period_id is not null then
    if not exists(select 1 from public.enterprise_overage_periods p
      where p.id=usage.overage_period_id and p.organization_id=p_org
        and p.period_end=contract.valid_until and p.period_end>clock_timestamp()
        and p.invoice_requested_at is null and p.invoice_amount_cents is null) then
      raise exception 'enterprise_meter_period_closed' using errcode='40001';
    end if;
  elsif usage.period_start<>kova_private.enterprise_usage_period(
    contract.plan#>>'{entitlements,creditReset}',contract.started_at) then
    raise exception 'enterprise_meter_period_closed' using errcode='40001';
  end if;
  update public.enterprise_workspace_usage set dispatched_at=clock_timestamp()
    where organization_id=p_org and request_id=p_req and member_id=p_actor;
  return true;
end;
$$;

-- Cancellation cannot race a second worker into refunding an accepted call.
create function public.release_enterprise_execution(p_actor uuid,p_org uuid,p_req uuid)
returns boolean language plpgsql security invoker set search_path='' as $$
declare usage public.enterprise_workspace_usage%rowtype;
begin
  select u.* into usage from public.enterprise_workspace_usage u
    where u.organization_id=p_org and u.member_id=p_actor and u.request_id=p_req
      and u.model like 'enterprise-feature:%' for update;
  if not found or usage.dispatched_at is not null then return false; end if;
  if usage.state='settled' then
    return usage.cost_micros=0 and not exists(select 1 from jsonb_each_text(usage.feature_units) e
      where e.value::numeric<>0);
  end if;
  if usage.state<>'reserved' then return false; end if;
  update public.enterprise_workspace_usage set state='settled',cost_micros=0,
    feature_units=(select jsonb_object_agg(e.key,0) from jsonb_each(usage.feature_units) e),
    finished_at=clock_timestamp()
    where organization_id=p_org and member_id=p_actor and request_id=p_req;
  return true;
end;
$$;

create function public.dispatch_enterprise_inference(p_actor uuid,p_org uuid,p_req uuid)
returns boolean language plpgsql security invoker set search_path='' as $$
declare
  usage public.enterprise_workspace_usage%rowtype;
  contract public.enterprise_workspace_contracts%rowtype;
begin
  perform kova_private.lock_organization_accounts(array[p_actor]);
  perform 1 from public.organizations o where o.id=p_org and o.state='active' for share;
  if not found then raise exception 'enterprise_workspace_forbidden' using errcode='42501'; end if;
  select c.* into contract from public.enterprise_workspace_contracts c
    where c.organization_id=p_org and c.state='active'
      and (c.valid_until is null or c.valid_until>clock_timestamp()) for share;
  if not found or not kova_private.auth_account_available(p_actor,true)
    or not exists(select 1 from public.organization_members m where m.organization_id=p_org
      and m.user_id=p_actor and m.revoked_at is null) then
    raise exception 'enterprise_workspace_forbidden' using errcode='42501';
  end if;
  select u.* into usage from public.enterprise_workspace_usage u
    where u.organization_id=p_org and u.member_id=p_actor and u.request_id=p_req
      and u.model not like 'enterprise-feature:%' for update;
  if not found or usage.state<>'reserved' or usage.dispatched_at is not null then return false; end if;
  if usage.contract_revision is distinct from contract.revision then
    raise exception 'enterprise_contract_changed' using errcode='40001';
  end if;
  if coalesce((contract.plan#>>array['entitlements','models',usage.model])::numeric,0)<=0
    or not coalesce((contract.plan#>'{entitlements,reasoning}') ? usage.reasoning,false) then
    raise exception 'enterprise_model_not_entitled' using errcode='42501';
  end if;
  if usage.overage_period_id is not null then
    if not exists(select 1 from public.enterprise_overage_periods p
      where p.id=usage.overage_period_id and p.organization_id=p_org
        and p.period_end=contract.valid_until and p.period_end>clock_timestamp()
        and p.invoice_requested_at is null and p.invoice_amount_cents is null) then
      raise exception 'enterprise_meter_period_closed' using errcode='40001';
    end if;
  elsif usage.period_start<>kova_private.enterprise_usage_period(
    contract.plan#>>'{entitlements,creditReset}',contract.started_at) then
    raise exception 'enterprise_meter_period_closed' using errcode='40001';
  end if;
  update public.enterprise_workspace_usage set dispatched_at=clock_timestamp()
    where organization_id=p_org and member_id=p_actor and request_id=p_req;
  return true;
end;
$$;

create or replace function public.finish_enterprise_inference(
  p_actor uuid,p_org uuid,p_req uuid,p_input integer,p_output integer,p_cost bigint
) returns boolean language plpgsql security invoker set search_path='' as $$
declare usage public.enterprise_workspace_usage%rowtype; verified boolean;
begin
  select u.* into usage from public.enterprise_workspace_usage u
    where u.organization_id=p_org and u.member_id=p_actor and u.request_id=p_req
      and u.model not like 'enterprise-feature:%' for update;
  if not found then return false; end if;
  if usage.state='settled' then
    return coalesce(usage.input_tokens=p_input and usage.output_tokens=p_output and usage.cost_micros=p_cost,false);
  end if;
  if usage.state<>'reserved' then return false; end if;
  verified:=p_input between 0 and usage.input_tokens and p_output between 0 and usage.output_tokens
    and p_cost between 0 and usage.cost_micros;
  update public.enterprise_workspace_usage set
    state=case when verified then 'settled' else 'uncertain' end,
    input_tokens=case when verified then p_input else input_tokens end,
    output_tokens=case when verified then p_output else output_tokens end,
    cost_micros=case when verified then p_cost else cost_micros end,finished_at=clock_timestamp()
    where organization_id=p_org and member_id=p_actor and request_id=p_req;
  return coalesce(verified,false);
end;
$$;

-- A lost settlement response can be retried with the identical receipt. A
-- different receipt, uncertain call, or another actor can never refund usage.
create or replace function public.finish_enterprise_feature_usage(
  p_actor uuid,p_org uuid,p_req uuid,p_units jsonb,p_cost bigint
) returns boolean language plpgsql security invoker set search_path='' as $$
declare
  usage public.enterprise_workspace_usage%rowtype;
  verified boolean:=false;
begin
  select u.* into usage from public.enterprise_workspace_usage u where u.organization_id=p_org
    and u.member_id=p_actor and u.request_id=p_req and u.model like 'enterprise-feature:%' for update;
  if not found then return false; end if;
  if usage.state='settled' then
    return coalesce(usage.feature_units=p_units and usage.cost_micros=p_cost,false);
  end if;
  if usage.state<>'reserved' then return false; end if;
  verified:=p_cost is not null and p_cost between 0 and usage.cost_micros
    and kova_private.enterprise_units_valid(p_units,
      kova_private.enterprise_feature_metrics(substr(usage.model,length('enterprise-feature:')+1)),0);
  if verified then
    verified:=not exists(select 1 from jsonb_each_text(p_units) e
      where e.value::numeric>(usage.feature_units->>e.key)::numeric);
  end if;
  update public.enterprise_workspace_usage u set
    state=case when verified then 'settled' else 'uncertain' end,
    feature_units=case when verified then p_units else usage.feature_units end,
    cost_micros=case when verified then p_cost else usage.cost_micros end,
    finished_at=transaction_timestamp()
    where u.organization_id=p_org and u.member_id=p_actor and u.request_id=p_req;
  return verified;
end;
$$;

revoke all on function public.read_enterprise_execution_scope(uuid,uuid,text,text,text),
  public.reserve_enterprise_execution(uuid,uuid,uuid,bigint,text,jsonb,bigint,text,text),
  public.dispatch_enterprise_feature_usage(uuid,uuid,uuid,bigint),
  public.release_enterprise_execution(uuid,uuid,uuid),
  public.dispatch_enterprise_inference(uuid,uuid,uuid),
  public.finish_enterprise_inference(uuid,uuid,uuid,integer,integer,bigint),
  public.finish_enterprise_feature_usage(uuid,uuid,uuid,jsonb,bigint) from public,anon,authenticated;
grant execute on function public.read_enterprise_execution_scope(uuid,uuid,text,text,text),
  public.reserve_enterprise_execution(uuid,uuid,uuid,bigint,text,jsonb,bigint,text,text),
  public.dispatch_enterprise_feature_usage(uuid,uuid,uuid,bigint),
  public.release_enterprise_execution(uuid,uuid,uuid),
  public.dispatch_enterprise_inference(uuid,uuid,uuid),
  public.finish_enterprise_inference(uuid,uuid,uuid,integer,integer,bigint),
  public.finish_enterprise_feature_usage(uuid,uuid,uuid,jsonb,bigint) to service_role;

-- All thirteen consumptive metrics share the same billing period. Capacity
-- remains a hard limit and is never billed as cumulative consumption.
create or replace function kova_private.enterprise_meter_terms(p_plan jsonb)
returns jsonb language plpgsql immutable security invoker set search_path='' as $$
declare
  rates jsonb:=p_plan->'overages';
  entitlements jsonb:=p_plan->'entitlements';
  terms jsonb:='{}'::jsonb;
  entry jsonb;
  metric text;
  feature text;
  included jsonb;
  due integer;
  agreed_due integer;
  rate numeric;
  units numeric;
  cap numeric;
begin
  if jsonb_typeof(rates) is distinct from 'array' or p_plan->>'currency' is distinct from 'usd'
    or p_plan->>'interval' is distinct from 'month' or entitlements->>'creditReset' is distinct from 'monthly'
    or jsonb_typeof(entitlements->'spendCapCents') is distinct from 'number' then return null; end if;
  if jsonb_array_length(rates) not between 1 and 13 then return null; end if;
  cap:=(entitlements->>'spendCapCents')::numeric;
  if cap not between 1 and 100000000 or scale(cap)<>0 then return null; end if;
  for entry in select value from jsonb_array_elements(rates) loop
    metric:=entry->>'allowance';
    if metric is null or terms ? metric then return null; end if;
    if metric='workspaceTokens' then
      included:=entitlements->'workspaceCredits';
    else
      select f into feature from unnest(array['work','autonomousCoding','acceleratedExecution','deepResearch',
        'imageGeneration','fileUploads','voice','cloudBrowser','computerUse','plugins','scheduledTasks']) f
        where metric=any(kova_private.enterprise_feature_metrics(f));
      if feature is null or entitlements#>array['features',feature] is distinct from 'true'::jsonb then return null; end if;
      included:=entitlements#>array['limits',metric];
    end if;
    if jsonb_typeof(included) is distinct from 'number'
      or jsonb_typeof(entry->'unitSize') is distinct from 'number'
      or jsonb_typeof(entry->'amountCents') is distinct from 'number'
      or jsonb_typeof(entry->'invoiceDueDays') is distinct from 'number' then return null; end if;
    if (included#>>'{}')::numeric not between 0 and 1000000000000
      or scale((included#>>'{}')::numeric)<>0
      or (entry->>'invoiceDueDays')::numeric not between 1 and 365
      or scale((entry->>'invoiceDueDays')::numeric)<>0 then return null; end if;
    due:=(entry->>'invoiceDueDays')::integer;
    rate:=(entry->>'amountCents')::numeric;
    units:=(entry->>'unitSize')::numeric;
    if rate not between 1 and cap or scale(rate)<>0 or units not between 1 and 1000000
      or scale(units)<>0 or (agreed_due is not null and agreed_due<>due) then return null; end if;
    agreed_due:=due;
    terms:=terms || jsonb_build_object(metric,jsonb_build_object('included',included,
      'unitSize',units,'amountCents',rate,'invoiceDueDays',due));
  end loop;
  return terms;
end;
$$;

-- Feature counts may accompany a separately metered inference reservation.
create or replace function public.reserve_enterprise_feature_usage(
  p_actor uuid,p_org uuid,p_req uuid,p_revision bigint,p_feature text,p_units jsonb,p_cost bigint
) returns void language plpgsql security invoker set search_path='' as $$
declare
  contract public.enterprise_workspace_contracts%rowtype;
  meter public.enterprise_overage_periods%rowtype;
  entitlements jsonb;
  v_period_start timestamptz;
  reserved_cost numeric;
begin
  if p_actor is null or p_org is null or p_req is null or p_revision is null or p_cost is null
    or p_cost not between 0 and 100000000
    or not kova_private.enterprise_units_valid(p_units,kova_private.enterprise_feature_metrics(p_feature),1)
    then
    raise exception 'enterprise_feature_reservation_invalid' using errcode='22023';
  end if;
  perform kova_private.lock_organization_accounts(array[p_actor]);
  perform 1 from public.organizations o where o.id=p_org and o.state='active' for share;
  if not found then raise exception 'enterprise_workspace_forbidden' using errcode='42501'; end if;
  select c.* into contract from public.enterprise_workspace_contracts c
    where c.organization_id=p_org and c.state='active' and (c.valid_until is null or c.valid_until>clock_timestamp())
    for update;
  if not found or not kova_private.auth_account_available(p_actor,true)
    or not exists(select 1 from public.organization_members m
      where m.organization_id=p_org and m.user_id=p_actor and m.revoked_at is null) then
    raise exception 'enterprise_workspace_forbidden' using errcode='42501';
  end if;
  if contract.revision<>p_revision then raise exception 'enterprise_contract_changed' using errcode='40001'; end if;
  entitlements:=contract.plan->'entitlements';
  if entitlements#>array['features',p_feature] is distinct from 'true'::jsonb then
    raise exception 'enterprise_feature_not_entitled' using errcode='42501';
  end if;
  if exists(select 1 from public.enterprise_workspace_usage u where u.organization_id=p_org and u.request_id=p_req) then
    raise exception 'enterprise_request_already_admitted' using errcode='23505';
  end if;
  v_period_start:=kova_private.enterprise_usage_period(entitlements->>'creditReset',contract.started_at);
  meter:=kova_private.open_enterprise_overage_period(contract);
  perform kova_private.enterprise_enforce_quantities(entitlements,meter.meter_terms,
    kova_private.enterprise_usage_quantities(p_org,v_period_start,meter.id,false),p_units);
  select coalesce(sum(u.cost_micros::numeric),0) into reserved_cost from public.enterprise_workspace_usage u
    where u.organization_id=p_org and (case when meter.id is null then u.created_at>=v_period_start
      else u.overage_period_id=meter.id end);
  if reserved_cost+p_cost>coalesce((entitlements->>'spendCapCents')::numeric,0)*10000 then
    raise exception 'enterprise_allowance_exhausted' using errcode='54000';
  end if;
  insert into public.enterprise_workspace_usage
    (organization_id,request_id,member_id,period_start,model,reasoning,input_tokens,output_tokens,cost_micros,
     overage_period_id,feature_units)
  values(p_org,p_req,p_actor,v_period_start,'enterprise-feature:'||p_feature,'feature',0,0,p_cost,meter.id,p_units);
end;
$$;

commit;
