begin;

create table public.enterprise_overage_periods (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.enterprise_workspace_contracts(organization_id),
  period_end timestamptz not null,
  request_id uuid not null references public.kova_enterprise_sales(request_id),
  stripe_environment text not null check(stripe_environment in ('live','sandbox')),
  stripe_customer_id text not null,
  stripe_subscription_id text not null,
  included_tokens bigint not null check(included_tokens>=0),
  unit_size integer not null check(unit_size between 1 and 1000000),
  invoice_due_days integer not null check(invoice_due_days between 1 and 365),
  rate_cents integer not null check(rate_cents between 0 and 100000000),
  meter_terms jsonb not null default '{}'::jsonb check(jsonb_typeof(meter_terms)='object'),
  invoice_breakdown jsonb check(invoice_breakdown is null or jsonb_typeof(invoice_breakdown)='object'),
  spend_cap_cents integer not null check(spend_cap_cents between 0 and 100000000),
  invoice_amount_cents integer check(invoice_amount_cents between 0 and spend_cap_cents),
  invoice_requested_at timestamptz,
  stripe_invoice_id text unique,
  stripe_invoice_status text check(stripe_invoice_status in ('draft','open','paid','void','uncollectible')),
  stripe_paid_at timestamptz,
  invoice_send_requested_at timestamptz,
  stripe_send_accepted_at timestamptz,
  check (stripe_send_accepted_at is null or invoice_send_requested_at is not null),
  unique(organization_id,period_end)
);
alter table public.enterprise_overage_periods enable row level security;
revoke all on public.enterprise_overage_periods from public,anon,authenticated;
grant select,insert,update on public.enterprise_overage_periods to service_role;
alter table public.enterprise_workspace_usage
  add column overage_period_id uuid references public.enterprise_overage_periods(id),
  add column feature_units jsonb not null default '{}'::jsonb check(jsonb_typeof(feature_units)='object');
create index enterprise_workspace_usage_overage_period
  on public.enterprise_workspace_usage(overage_period_id) where overage_period_id is not null;


-- Use one reservation ledger and one signed billing-period binding for every
-- consumptive allowance. Capacity (stored bytes and assistant count) remains
-- an instantaneous hard cap, not an accumulating usage counter.
create function kova_private.enterprise_feature_metrics(p_feature text)
returns text[] language sql immutable security invoker set search_path='' as $$
  select case p_feature
    when 'work' then array['workRuns']
    when 'autonomousCoding' then array['codingRuns']
    when 'acceleratedExecution' then array['acceleratedRuns']
    when 'deepResearch' then array['researchRuns']
    when 'imageGeneration' then array['images']
    when 'fileUploads' then array['uploadCount','uploadBytes']
    when 'voice' then array['voiceSeconds']
    when 'cloudBrowser' then array['cloudBrowserSeconds']
    when 'computerUse' then array['computerUseSeconds']
    when 'plugins' then array['pluginCalls']
    when 'scheduledTasks' then array['scheduledTaskRuns']
    else null end
$$;

create function kova_private.enterprise_units_valid(p_units jsonb,p_keys text[],p_min bigint)
returns boolean language plpgsql immutable security invoker set search_path='' as $$
begin
  if p_keys is null or p_units is null or jsonb_typeof(p_units)<>'object' then return false; end if;
  return (select count(*)=cardinality(p_keys) and
    coalesce(bool_and(e.key=any(p_keys) and jsonb_typeof(e.value)='number'
      and case when jsonb_typeof(e.value)='number' then
        (e.value#>>'{}')::numeric between p_min and 1000000000000
        and scale((e.value#>>'{}')::numeric)=0 else false end),false)
    from jsonb_each(p_units) e);
end;
$$;

create function kova_private.enterprise_meter_terms(p_plan jsonb)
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
  if jsonb_array_length(rates) not between 1 and 12 then return null; end if;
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

-- Caller holds the same contract row lock used for token inference. A period
-- is created only for an accepted, paid Stripe subscription with identical terms.
create function kova_private.open_enterprise_overage_period(p_contract public.enterprise_workspace_contracts)
returns public.enterprise_overage_periods language plpgsql security invoker set search_path='' as $$
declare
  terms jsonb:=kova_private.enterprise_meter_terms(p_contract.plan);
  sale public.kova_enterprise_sales%rowtype;
  meter public.enterprise_overage_periods%rowtype;
  due integer;
  included bigint:=coalesce((p_contract.plan#>>'{entitlements,workspaceCredits}')::bigint,0);
  token_size integer:=coalesce((terms#>>'{workspaceTokens,unitSize}')::integer,1);
  token_rate integer:=coalesce((terms#>>'{workspaceTokens,amountCents}')::integer,0);
  cap integer:=coalesce((p_contract.plan#>>'{entitlements,spendCapCents}')::integer,0);
begin
  if terms is null then return null; end if;
  select s.* into sale from public.kova_enterprise_sales s
    where s.organization_id=p_contract.organization_id and s.state='active' and s.accepted_owner is not null
      and s.plan=p_contract.plan and s.active_until=p_contract.valid_until
      and s.active_until>clock_timestamp() and s.active_until<=now()+interval '32 days'
      and s.stripe_subscription_id is not null and s.stripe_customer_id is not null
      and s.stripe_environment in ('live','sandbox');
  if not found then return null; end if;
  select min((e.value->>'invoiceDueDays')::integer) into due from jsonb_each(terms) e;
  insert into public.enterprise_overage_periods
    (organization_id,period_end,request_id,stripe_environment,stripe_customer_id,stripe_subscription_id,
     included_tokens,unit_size,invoice_due_days,rate_cents,spend_cap_cents,meter_terms)
  values(p_contract.organization_id,sale.active_until,sale.request_id,sale.stripe_environment,
    sale.stripe_customer_id,sale.stripe_subscription_id,included,token_size,due,token_rate,cap,terms)
  on conflict (organization_id,period_end) do nothing;
  select p.* into meter from public.enterprise_overage_periods p
    where p.organization_id=p_contract.organization_id and p.period_end=sale.active_until for update;
  if not found or meter.period_end<=clock_timestamp()
    or meter.invoice_requested_at is not null or meter.invoice_amount_cents is not null then
    raise exception 'enterprise_meter_period_closed' using errcode='40001';
  end if;
  if meter.request_id is distinct from sale.request_id or meter.stripe_environment is distinct from sale.stripe_environment
    or meter.stripe_customer_id is distinct from sale.stripe_customer_id
    or meter.stripe_subscription_id is distinct from sale.stripe_subscription_id
    or meter.meter_terms is distinct from terms or meter.included_tokens is distinct from included
    or meter.unit_size is distinct from token_size or meter.rate_cents is distinct from token_rate
    or meter.invoice_due_days is distinct from due or meter.spend_cap_cents is distinct from cap then
    raise exception 'enterprise_meter_terms_changed' using errcode='40001';
  end if;
  return meter;
end;
$$;

create function kova_private.enterprise_usage_quantities(
  p_org uuid,p_period timestamptz,p_meter uuid,p_settled_only boolean
) returns jsonb language sql stable security invoker set search_path='' as $$
  with rows as (
    select u.input_tokens,u.output_tokens,u.feature_units
    from public.enterprise_workspace_usage u
    where u.organization_id=p_org and (case when p_meter is null then u.created_at>=p_period
      else u.overage_period_id=p_meter end)
      and (not p_settled_only or u.state='settled')
  ), quantities as (
    select 'workspaceTokens'::text as metric,coalesce(sum(input_tokens::numeric+output_tokens),0) as amount from rows
    union all
    select e.key,sum(e.value::numeric) from rows r cross join lateral jsonb_each_text(r.feature_units) e group by e.key
  )
  select coalesce(jsonb_object_agg(metric,amount),'{}'::jsonb) from quantities
$$;

create function kova_private.enterprise_overage_breakdown(p_terms jsonb,p_quantities jsonb)
returns jsonb language sql immutable security invoker set search_path='' as $$
  select coalesce(jsonb_object_agg(e.key,jsonb_build_object(
    'used',coalesce((p_quantities->>e.key)::numeric,0),'included',(e.value->>'included')::numeric,
    'unitSize',(e.value->>'unitSize')::numeric,'rateCents',(e.value->>'amountCents')::numeric,
    'chargeCents',ceil(greatest(coalesce((p_quantities->>e.key)::numeric,0)-
      (e.value->>'included')::numeric,0)/(e.value->>'unitSize')::numeric)*(e.value->>'amountCents')::numeric
  )),'{}'::jsonb) from jsonb_each(coalesce(p_terms,'{}'::jsonb)) e
$$;

create function kova_private.enterprise_projected_quantities(p_existing jsonb,p_delta jsonb)
returns jsonb language sql immutable security invoker set search_path='' as $$
  select coalesce(jsonb_object_agg(metric,amount),'{}'::jsonb) from (
    select metric,sum(amount) amount from (
      select e.key metric,e.value::numeric amount from jsonb_each_text(p_existing) e
      union all select e.key,e.value::numeric from jsonb_each_text(p_delta) e
    ) all_units group by metric
  ) totals
$$;

create function kova_private.enterprise_enforce_quantities(
  p_entitlements jsonb,p_terms jsonb,p_existing jsonb,p_delta jsonb
) returns void language plpgsql security invoker set search_path='' as $$
declare
  totals jsonb:=kova_private.enterprise_projected_quantities(p_existing,p_delta);
  item record;
  included jsonb;
  due numeric;
begin
  for item in select * from jsonb_each(p_delta) loop
    if not coalesce(p_terms ? item.key,false) then
      included:=case when item.key='workspaceTokens' then p_entitlements->'workspaceCredits'
        else p_entitlements#>array['limits',item.key] end;
      if jsonb_typeof(included) is distinct from 'number'
        or (totals->>item.key)::numeric>(included#>>'{}')::numeric then
        raise exception 'enterprise_allowance_exhausted' using errcode='54000';
      end if;
    end if;
  end loop;
  select coalesce(sum((e.value->>'chargeCents')::numeric),0) into due
    from jsonb_each(kova_private.enterprise_overage_breakdown(p_terms,totals)) e;
  if due>coalesce((p_entitlements->>'spendCapCents')::numeric,0) then
    raise exception 'enterprise_allowance_exhausted' using errcode='54000';
  end if;
end;
$$;

create or replace function public.reserve_enterprise_inference(
  p_actor uuid,p_org uuid,p_req uuid,p_revision bigint,p_model text,p_reasoning text,
  p_input integer,p_output integer,p_cost bigint
) returns void language plpgsql security invoker set search_path='' as $$
declare
  v_contract public.enterprise_workspace_contracts%rowtype;
  v_entitlements jsonb;
  v_period timestamptz;
  v_org_cost bigint;
  v_member_requests bigint;
  v_member_credits bigint;
  v_model_requests bigint;
  v_meter public.enterprise_overage_periods%rowtype;
begin
  if p_req is null or p_input is null or p_output is null or p_cost is null or p_revision is null
    or p_input not between 1 and 250000 or p_output not between 1 and 16384
    or p_cost not between 1 and 100000000 then
    raise exception 'enterprise_reservation_invalid' using errcode='22023';
  end if;
  -- Match the workspace lock order. Revocation and suspension wait on admission
  -- without allowing the request to race past the membership check.
  perform kova_private.lock_organization_accounts(array[p_actor]);
  perform 1 from public.organizations o where o.id=p_org and o.state='active' for share;
  if not found then raise exception 'enterprise_workspace_forbidden' using errcode='42501'; end if;
  select c.* into v_contract from public.enterprise_workspace_contracts c
    where c.organization_id=p_org and c.state='active' and (c.valid_until is null or c.valid_until>now()) for update;
  if not found or not kova_private.auth_account_available(p_actor,true)
    or not exists(select 1 from public.organization_members m
      where m.organization_id=p_org and m.user_id=p_actor and m.revoked_at is null) then
    raise exception 'enterprise_workspace_forbidden' using errcode='42501';
  end if;
  if p_revision<>v_contract.revision then
    raise exception 'enterprise_contract_changed' using errcode='40001';
  end if;
  v_entitlements:=v_contract.plan->'entitlements';
  if p_model is null or p_reasoning is null
    or jsonb_typeof(v_entitlements->'models'->p_model) is distinct from 'number'
    or coalesce((v_entitlements->'reasoning') ? p_reasoning,false) is false then
    raise exception 'enterprise_model_not_entitled' using errcode='42501';
  end if;
  if exists(select 1 from public.enterprise_workspace_usage u
    where u.organization_id=p_org and u.request_id=p_req) then
    raise exception 'enterprise_request_already_admitted' using errcode='23505';
  end if;
  v_period:=kova_private.enterprise_usage_period(v_entitlements->>'creditReset',v_contract.started_at);
  v_meter:=kova_private.open_enterprise_overage_period(v_contract);
  select coalesce(sum(u.cost_micros),0),
    count(*) filter (where u.member_id=p_actor and u.model not like 'enterprise-feature:%'),
    coalesce(sum(u.input_tokens+u.output_tokens) filter (where u.member_id=p_actor),0),
    count(*) filter (where u.model=p_model)
  into v_org_cost,v_member_requests,v_member_credits,v_model_requests
  from public.enterprise_workspace_usage u where u.organization_id=p_org and (
    case when v_meter.id is null then u.created_at>=v_period else u.overage_period_id=v_meter.id end
  );
  perform kova_private.enterprise_enforce_quantities(v_entitlements,v_meter.meter_terms,
    kova_private.enterprise_usage_quantities(p_org,v_period,v_meter.id,false),
    jsonb_build_object('workspaceTokens',p_input::bigint+p_output));
  if v_org_cost+p_cost>coalesce((v_entitlements->>'spendCapCents')::bigint,0)*10000
    or v_model_requests>=coalesce((v_entitlements->'models'->>p_model)::bigint,0)
    or v_member_requests>=coalesce((v_entitlements->>'memberRequestLimit')::bigint,1000000000000)
    or v_member_credits+p_input+p_output>coalesce((v_entitlements->>'memberTokenLimit')::bigint,1000000000000) then
    raise exception 'enterprise_allowance_exhausted' using errcode='54000';
  end if;
  insert into public.enterprise_workspace_usage
    (organization_id,request_id,member_id,period_start,model,reasoning,input_tokens,output_tokens,cost_micros,overage_period_id)
    values (p_org,p_req,p_actor,v_period,p_model,p_reasoning,p_input,p_output,p_cost,v_meter.id);
end;
$$;


-- Reservations are server-only. The metric mapping is not caller-selectable:
-- one feature has one exact set of units. An interrupted provider call keeps
-- its full reservation until an authoritative receipt can settle it.
create function public.reserve_enterprise_feature_usage(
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
    or (p_feature<>'fileUploads' and p_cost=0) then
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

create function public.finish_enterprise_feature_usage(
  p_actor uuid,p_org uuid,p_req uuid,p_units jsonb,p_cost bigint
) returns boolean language plpgsql security invoker set search_path='' as $$
declare
  usage public.enterprise_workspace_usage%rowtype;
  verified boolean:=false;
begin
  select u.* into usage from public.enterprise_workspace_usage u where u.organization_id=p_org
    and u.member_id=p_actor and u.request_id=p_req and u.state='reserved' and u.model like 'enterprise-feature:%'
    for update;
  if not found then return false; end if;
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

-- The upload path writes only to this organization's shared text collection.
-- Resource authorization, storage cap, consumption admission and settlement
-- are one transaction: a denied or failed upload cannot consume an allowance.
create function public.read_enterprise_upload_available(p_actor uuid,p_org uuid,p_kind text)
returns boolean language sql stable security invoker set search_path='' as $$
  select p_kind in ('knowledge','resource') and exists (
    select 1 from public.enterprise_workspace_contracts c
      join public.organizations o on o.id=c.organization_id and o.state='active'
      join public.organization_members m on m.organization_id=o.id and m.user_id=p_actor
        and m.revoked_at is null and m.role in ('owner','admin')
    where c.organization_id=p_org and c.state='active' and (c.valid_until is null or c.valid_until>now())
      and kova_private.auth_account_available(p_actor,true)
      and c.plan#>'{entitlements,features,fileUploads}'='true'::jsonb
      and c.plan#>'{entitlements,features,workspaceAdministration}'='true'::jsonb
      and c.plan#>array['entitlements','features',case p_kind when 'knowledge' then 'companyKnowledge'
        else 'sharedResources' end]='true'::jsonb
      and coalesce((c.plan#>'{entitlements,administration}') ? 'resources',false)
      and jsonb_typeof(c.plan#>'{entitlements,limits,uploadCount}')='number'
      and jsonb_typeof(c.plan#>'{entitlements,limits,uploadBytes}')='number'
  )
$$;

create function public.upload_enterprise_workspace_text(
  p_actor uuid,p_org uuid,p_req uuid,p_kind text,p_title text,p_content text
) returns jsonb language plpgsql security invoker set search_path='' as $$
declare
  contract public.enterprise_workspace_contracts%rowtype;
  units jsonb;
  result jsonb;
begin
  if p_kind is null or p_kind not in ('knowledge','resource') or p_req is null
    or char_length(btrim(coalesce(p_title,''))) not between 1 and 120
    or char_length(btrim(coalesce(p_content,''))) not between 1 and 12000
    or octet_length(coalesce(p_content,''))>48000 then
    raise exception 'enterprise_resource_invalid' using errcode='22023';
  end if;
  perform kova_private.lock_organization_accounts(array[p_actor]);
  perform 1 from public.organizations o where o.id=p_org and o.state='active' for update;
  if not found then raise exception 'enterprise_workspace_forbidden' using errcode='42501'; end if;
  select * into contract from public.enterprise_workspace_contracts c where c.organization_id=p_org for update;
  if not found or not public.read_enterprise_upload_available(p_actor,p_org,p_kind) then
    raise exception 'enterprise_feature_not_entitled' using errcode='42501';
  end if;
  units:=jsonb_build_object('uploadCount',1,'uploadBytes',octet_length(p_content));
  perform public.reserve_enterprise_feature_usage(p_actor,p_org,p_req,contract.revision,'fileUploads',units,0);
  result:=public.access_enterprise_workspace_resources(p_actor,p_org,p_kind,'create',null,null,p_title,p_content);
  if not public.finish_enterprise_feature_usage(p_actor,p_org,p_req,units,0) then
    raise exception 'enterprise_upload_settlement_failed' using errcode='40001';
  end if;
  return result;
end;
$$;

revoke all on function kova_private.enterprise_feature_metrics(text),
  kova_private.enterprise_units_valid(jsonb,text[],bigint),kova_private.enterprise_meter_terms(jsonb),
  kova_private.open_enterprise_overage_period(public.enterprise_workspace_contracts),
  kova_private.enterprise_usage_quantities(uuid,timestamptz,uuid,boolean),
  kova_private.enterprise_overage_breakdown(jsonb,jsonb),kova_private.enterprise_projected_quantities(jsonb,jsonb),
  kova_private.enterprise_enforce_quantities(jsonb,jsonb,jsonb,jsonb),
  public.reserve_enterprise_feature_usage(uuid,uuid,uuid,bigint,text,jsonb,bigint),
  public.finish_enterprise_feature_usage(uuid,uuid,uuid,jsonb,bigint),
  public.read_enterprise_upload_available(uuid,uuid,text),
  public.upload_enterprise_workspace_text(uuid,uuid,uuid,text,text,text) from public,anon,authenticated;
grant execute on function kova_private.enterprise_feature_metrics(text),
  kova_private.enterprise_units_valid(jsonb,text[],bigint),kova_private.enterprise_meter_terms(jsonb),
  kova_private.open_enterprise_overage_period(public.enterprise_workspace_contracts),
  kova_private.enterprise_usage_quantities(uuid,timestamptz,uuid,boolean),
  kova_private.enterprise_overage_breakdown(jsonb,jsonb),kova_private.enterprise_projected_quantities(jsonb,jsonb),
  kova_private.enterprise_enforce_quantities(jsonb,jsonb,jsonb,jsonb),
  public.reserve_enterprise_feature_usage(uuid,uuid,uuid,bigint,text,jsonb,bigint),
  public.finish_enterprise_feature_usage(uuid,uuid,uuid,jsonb,bigint),
  public.read_enterprise_upload_available(uuid,uuid,text),
  public.upload_enterprise_workspace_text(uuid,uuid,uuid,text,text,text) to service_role;

create function public.claim_enterprise_overage_invoice(p_request uuid,p_period uuid)
returns jsonb language plpgsql security invoker set search_path='' as $$
declare
  v_period public.enterprise_overage_periods%rowtype;
  v_breakdown jsonb;
  v_due numeric;
begin
  select p.* into v_period from public.enterprise_overage_periods p
   where p.id=p_period and p.request_id=p_request and p.period_end<=transaction_timestamp() for update;
  if not found then raise exception 'enterprise_overage_period_unavailable' using errcode='P0002'; end if;
  if v_period.invoice_amount_cents is null then
    if exists(select 1 from public.enterprise_workspace_usage u where u.overage_period_id=p_period and u.state in ('reserved','uncertain')) then
      raise exception 'enterprise_overage_pending_usage' using errcode='40001';
    end if;
    v_breakdown:=kova_private.enterprise_overage_breakdown(v_period.meter_terms,
      kova_private.enterprise_usage_quantities(v_period.organization_id,null,p_period,true));
    select coalesce(sum((e.value->>'chargeCents')::numeric),0) into v_due
      from jsonb_each(v_breakdown) e;
    if v_due>v_period.spend_cap_cents then
      raise exception 'enterprise_overage_invalid_amount' using errcode='22023';
    end if;
    update public.enterprise_overage_periods p set invoice_amount_cents=v_due::integer,
       invoice_breakdown=v_breakdown,invoice_requested_at=transaction_timestamp() where p.id=p_period returning * into v_period;
  end if;
  return to_jsonb(v_period);
end;
$$;
revoke all on function public.claim_enterprise_overage_invoice(uuid,uuid) from public,anon,authenticated;
grant execute on function public.claim_enterprise_overage_invoice(uuid,uuid) to service_role;

-- A verified platform administrator may reconcile a provider receipt before an
-- invoice is claimed. This never sends an invoice or takes payment.
create function public.reconcile_enterprise_overage_usage(
  p_request uuid,p_period uuid,p_usage uuid,p_actor uuid,
  p_input integer,p_output integer,p_cost bigint,p_evidence text,p_feature_units jsonb default null
) returns void language plpgsql security invoker set search_path='' as $$
declare
  v_period public.enterprise_overage_periods%rowtype;
  v_usage public.enterprise_workspace_usage%rowtype;
begin
  if p_actor is null or not kova_private.auth_account_available(p_actor,true)
    or p_input is null or p_output is null or p_cost is null
    or p_input<0 or p_output<0 or p_cost<0 or p_evidence is null
    or length(btrim(p_evidence)) not between 10 and 2500 then
    raise exception 'enterprise_reconciliation_invalid' using errcode='22023';
  end if;
  select * into v_period from public.enterprise_overage_periods p
    where p.id=p_period and p.request_id=p_request for update;
  if not found then raise exception 'enterprise_overage_period_unavailable' using errcode='P0002'; end if;
  if v_period.period_end>clock_timestamp() or v_period.invoice_requested_at is not null
    or v_period.invoice_amount_cents is not null or v_period.stripe_invoice_id is not null then
    raise exception 'enterprise_reconciliation_period_unavailable' using errcode='40001';
  end if;
  select * into v_usage from public.enterprise_workspace_usage u
    where u.organization_id=v_period.organization_id and u.overage_period_id=p_period
      and u.request_id=p_usage for update;
  if not found then raise exception 'enterprise_reconciliation_usage_unavailable' using errcode='P0002'; end if;
  if v_usage.state not in ('uncertain','reserved') or
    (v_usage.state='reserved' and v_usage.created_at>clock_timestamp()-interval '24 hours') then
    raise exception 'enterprise_reconciliation_usage_pending' using errcode='40001';
  end if;
  if v_usage.model like 'enterprise-feature:%' then
    if not kova_private.enterprise_units_valid(p_feature_units,
      kova_private.enterprise_feature_metrics(substr(v_usage.model,length('enterprise-feature:')+1)),0)
      or exists(select 1 from jsonb_each_text(p_feature_units) e where e.value::numeric>(v_usage.feature_units->>e.key)::numeric) then
      raise exception 'enterprise_reconciliation_invalid' using errcode='22023';
    end if;
  elsif p_feature_units is not null then
    raise exception 'enterprise_reconciliation_invalid' using errcode='22023';
  end if;
  if p_input>v_usage.input_tokens or p_output>v_usage.output_tokens or p_cost>v_usage.cost_micros then
    raise exception 'enterprise_reconciliation_exceeds_reservation' using errcode='22023';
  end if;
  update public.enterprise_workspace_usage set state='settled',input_tokens=p_input,
    output_tokens=p_output,cost_micros=p_cost,
    feature_units=coalesce(p_feature_units,v_usage.feature_units),finished_at=transaction_timestamp()
    where organization_id=v_period.organization_id and request_id=p_usage;
  insert into public.kova_enterprise_sales_history(request_id,action,actor,private_note)
    values(p_request,'reconcile_overage_usage',p_actor,
      format('Period %s; usage %s; reserved input/output/cost %s/%s/%s; verified %s/%s/%s; units %s -> %s; evidence: %s',
        p_period,p_usage,v_usage.input_tokens,v_usage.output_tokens,v_usage.cost_micros,
        p_input,p_output,p_cost,v_usage.feature_units,coalesce(p_feature_units,v_usage.feature_units),btrim(p_evidence)));
end;
$$;
revoke all on function public.reconcile_enterprise_overage_usage(uuid,uuid,uuid,uuid,integer,integer,bigint,text,jsonb) from public,anon,authenticated;
grant execute on function public.reconcile_enterprise_overage_usage(uuid,uuid,uuid,uuid,integer,integer,bigint,text,jsonb) to service_role;

commit;
