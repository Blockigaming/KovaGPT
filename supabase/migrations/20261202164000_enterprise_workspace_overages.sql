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
  rate_cents integer not null check(rate_cents between 1 and 100000000),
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
  add column overage_period_id uuid references public.enterprise_overage_periods(id);
create index enterprise_workspace_usage_overage_period
  on public.enterprise_workspace_usage(overage_period_id) where overage_period_id is not null;

create or replace function public.reserve_enterprise_inference(
  p_actor uuid,p_org uuid,p_req uuid,p_revision bigint,p_model text,p_reasoning text,
  p_input integer,p_output integer,p_cost bigint
) returns void language plpgsql security invoker set search_path='' as $$
declare
  v_contract public.enterprise_workspace_contracts%rowtype;
  v_entitlements jsonb;
  v_period timestamptz;
  v_org_credits bigint;
  v_org_cost bigint;
  v_member_requests bigint;
  v_member_credits bigint;
  v_model_requests bigint;
  v_sale public.kova_enterprise_sales%rowtype;
  v_rate jsonb;
  v_meter public.enterprise_overage_periods%rowtype;
  v_overage_cents numeric:=0;
  v_included bigint;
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
  v_included:=coalesce((v_entitlements->>'workspaceCredits')::bigint,0);
  if jsonb_array_length(coalesce(v_contract.plan->'overages','[]'::jsonb))=1 then
    v_rate:=v_contract.plan->'overages'->0;
    if v_rate->>'allowance'='workspaceTokens'
      and (v_rate->>'unitSize')::integer between 1 and 1000000
      and (v_rate->>'invoiceDueDays')::integer between 1 and 365
      and (v_rate->>'amountCents')::integer between 1 and 100000000
      and v_contract.plan->>'currency'='usd' and v_contract.plan->>'interval'='month' then
      select s.* into v_sale from public.kova_enterprise_sales s
      where s.organization_id=p_org and s.state='active' and s.accepted_owner is not null
        and s.plan=v_contract.plan and s.active_until=v_contract.valid_until
        and s.active_until>now() and s.active_until<=now()+interval '32 days'
        and s.stripe_subscription_id is not null and s.stripe_customer_id is not null
        and s.stripe_environment in ('live','sandbox');
      if found then
        insert into public.enterprise_overage_periods
          (organization_id,period_end,request_id,stripe_environment,stripe_customer_id,
           stripe_subscription_id,included_tokens,unit_size,invoice_due_days,rate_cents,spend_cap_cents)
          values(p_org,v_sale.active_until,v_sale.request_id,v_sale.stripe_environment,
           v_sale.stripe_customer_id,v_sale.stripe_subscription_id,v_included,
           (v_rate->>'unitSize')::integer,(v_rate->>'invoiceDueDays')::integer,(v_rate->>'amountCents')::integer,
           coalesce((v_entitlements->>'spendCapCents')::integer,0))
          on conflict (organization_id,period_end) do nothing;
        select * into v_meter from public.enterprise_overage_periods
          where organization_id=p_org and period_end=v_sale.active_until for update;
        if not found or v_meter.period_end<=clock_timestamp()
          or v_meter.invoice_requested_at is not null or v_meter.invoice_amount_cents is not null then
          raise exception 'enterprise_meter_period_closed' using errcode='40001';
        end if;
        if v_meter.request_id is distinct from v_sale.request_id
          or v_meter.stripe_environment is distinct from v_sale.stripe_environment
          or v_meter.stripe_customer_id is distinct from v_sale.stripe_customer_id
          or v_meter.included_tokens is distinct from v_included
          or v_meter.unit_size is distinct from (v_rate->>'unitSize')::integer
          or v_meter.invoice_due_days is distinct from (v_rate->>'invoiceDueDays')::integer
          or v_meter.rate_cents is distinct from (v_rate->>'amountCents')::integer
          or v_meter.spend_cap_cents is distinct from (v_entitlements->>'spendCapCents')::integer
          or v_meter.stripe_subscription_id is distinct from v_sale.stripe_subscription_id then
          raise exception 'enterprise_meter_terms_changed' using errcode='40001';
        end if;
      end if;
    end if;
  end if;
  select coalesce(sum(u.input_tokens+u.output_tokens),0),coalesce(sum(u.cost_micros),0),
    count(*) filter (where u.member_id=p_actor),
    coalesce(sum(u.input_tokens+u.output_tokens) filter (where u.member_id=p_actor),0),
    count(*) filter (where u.model=p_model)
  into v_org_credits,v_org_cost,v_member_requests,v_member_credits,v_model_requests
  from public.enterprise_workspace_usage u where u.organization_id=p_org and (
    case when v_meter.id is null then u.created_at>=v_period else u.overage_period_id=v_meter.id end
  );
  if v_meter.id is not null then
    v_overage_cents:=ceil(greatest(v_org_credits+p_input+p_output-v_included,0)::numeric/v_meter.unit_size)*v_meter.rate_cents;
  end if;
  if (v_meter.id is null and v_org_credits+p_input+p_output>v_included)
    or v_overage_cents>coalesce((v_entitlements->>'spendCapCents')::bigint,0)
    or v_org_cost+p_cost>coalesce((v_entitlements->>'spendCapCents')::bigint,0)*10000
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

create function public.claim_enterprise_overage_invoice(p_request uuid,p_period uuid)
returns jsonb language plpgsql security invoker set search_path='' as $$
declare
  v_period public.enterprise_overage_periods%rowtype;
  v_settled bigint;
  v_due numeric;
begin
  select p.* into v_period from public.enterprise_overage_periods p
   where p.id=p_period and p.request_id=p_request and p.period_end<=transaction_timestamp() for update;
  if not found then raise exception 'enterprise_overage_period_unavailable' using errcode='P0002'; end if;
  if v_period.invoice_amount_cents is null then
    if exists(select 1 from public.enterprise_workspace_usage u where u.overage_period_id=p_period and u.state in ('reserved','uncertain')) then
      raise exception 'enterprise_overage_pending_usage' using errcode='40001';
    end if;
    select coalesce(sum(u.input_tokens+u.output_tokens),0) into v_settled
      from public.enterprise_workspace_usage u where u.overage_period_id=p_period and u.state='settled';
    v_due:=ceil(greatest(v_settled-v_period.included_tokens,0)::numeric/v_period.unit_size)*v_period.rate_cents;
    if v_due>v_period.spend_cap_cents then
      raise exception 'enterprise_overage_invalid_amount' using errcode='22023';
    end if;
    update public.enterprise_overage_periods p set invoice_amount_cents=v_due::integer,
       invoice_requested_at=transaction_timestamp() where p.id=p_period returning * into v_period;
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
  p_input integer,p_output integer,p_cost bigint,p_evidence text
) returns void language plpgsql security invoker set search_path='' as $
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
  if p_input>v_usage.input_tokens or p_output>v_usage.output_tokens or p_cost>v_usage.cost_micros then
    raise exception 'enterprise_reconciliation_exceeds_reservation' using errcode='22023';
  end if;
  update public.enterprise_workspace_usage set state='settled',input_tokens=p_input,
    output_tokens=p_output,cost_micros=p_cost,finished_at=transaction_timestamp()
    where organization_id=v_period.organization_id and request_id=p_usage;
  insert into public.kova_enterprise_sales_history(request_id,action,actor,private_note)
    values(p_request,'reconcile_overage_usage',p_actor,
      format('Period %s; usage %s; reserved input/output/cost %s/%s/%s; verified %s/%s/%s; evidence: %s',
        p_period,p_usage,v_usage.input_tokens,v_usage.output_tokens,v_usage.cost_micros,
        p_input,p_output,p_cost,btrim(p_evidence)));
end;
$;
revoke all on function public.reconcile_enterprise_overage_usage(uuid,uuid,uuid,uuid,integer,integer,bigint,text) from public,anon,authenticated;
grant execute on function public.reconcile_enterprise_overage_usage(uuid,uuid,uuid,uuid,integer,integer,bigint,text) to service_role;

commit;
