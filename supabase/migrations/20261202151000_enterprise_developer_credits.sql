begin;

create table public.enterprise_developer_credit_links (
  organization_id uuid primary key references public.enterprise_workspace_contracts(organization_id),
  account_id uuid not null unique references public.developer_credit_accounts(id),
  linked_at timestamptz not null default now()
);

create table public.enterprise_developer_credit_allocations (
  request_id uuid primary key references public.developer_api_requests(id),
  organization_id uuid not null references public.enterprise_developer_credit_links(organization_id),
  period_end timestamptz not null,
  reserved_amount numeric(20,8) not null check (reserved_amount > 0),
  spent_amount numeric(20,8) check (spent_amount between 0 and reserved_amount)
);
create index enterprise_developer_credit_period_idx
  on public.enterprise_developer_credit_allocations(organization_id,period_end);
alter table public.enterprise_developer_credit_links enable row level security;
alter table public.enterprise_developer_credit_allocations enable row level security;
revoke all on public.enterprise_developer_credit_links,public.enterprise_developer_credit_allocations from public,anon,authenticated;
grant select,insert on public.enterprise_developer_credit_links to service_role;
grant select,insert,update on public.enterprise_developer_credit_allocations to service_role;

create function public.link_enterprise_developer_credits(p_owner uuid,p_organization uuid,p_account uuid)
returns jsonb language plpgsql security invoker set search_path='' as $$
declare linked uuid;
begin
  perform pg_advisory_xact_lock(hashtextextended('developer_billing',0));
  if not exists(
    select 1 from public.enterprise_workspace_contracts c
    join public.organizations o on o.id=c.organization_id and o.state='active'
    join public.organization_members m on m.organization_id=c.organization_id and m.user_id=p_owner
    join public.developer_account_owners d on d.owner_id=p_owner and d.account_id=p_account
    join public.developer_credit_accounts a on a.id=d.account_id and a.currency='USD' and a.suspended_at is null
    join public.kova_enterprise_sales s on s.organization_id=c.organization_id
    where c.organization_id=p_organization and c.state='active' and m.role='owner' and m.revoked_at is null
      and c.valid_until>now() and s.state='active' and s.active_until=c.valid_until
      and s.stripe_subscription_id is not null and s.stripe_environment='live'
      and c.plan->>'interval'='month' and c.plan->>'currency'='usd'
      and c.plan#>>'{entitlements,creditReset}'='monthly'
      and jsonb_typeof(c.plan#>'{entitlements,apiCredits}')='number'
  ) then raise exception 'enterprise_developer_credit_link_forbidden' using errcode='42501'; end if;
  select account_id into linked from public.enterprise_developer_credit_links where organization_id=p_organization;
  if linked is null then
    insert into public.enterprise_developer_credit_links(organization_id,account_id) values(p_organization,p_account);
  elsif linked is distinct from p_account then
    raise exception 'enterprise_developer_credit_account_already_linked' using errcode='23505';
  end if;
  return jsonb_build_object('accountId',p_account,'organizationId',p_organization);
end
$$;

alter function public.admit_developer_billing(uuid,text,text,text,text,text,uuid,jsonb,jsonb)
  set schema kova_private;

create function public.admit_developer_billing(
  p_key uuid,p_request_key text,p_fingerprint text,p_provider text,p_model text,
  p_capability text,p_version uuid,p_quote jsonb,p_limits jsonb
) returns jsonb language plpgsql security invoker set search_path='' as $$
declare
  account uuid; organization uuid; paid_until timestamptz;
  allowance numeric; used numeric; grant_amount numeric; quoted numeric;
  balance numeric; admitted jsonb;
begin
  perform pg_advisory_xact_lock(hashtextextended('developer_billing',0));
  quoted := (p_quote->>'maximumReservedCharge')::numeric;
  if quoted > 0 and quoted<=1000000000 and quoted=round(quoted,8)
    and not exists(select 1 from public.developer_api_requests where request_key=p_key::text||':'||p_request_key) then
    select d.account_id,l.organization_id,s.active_until,
      (c.plan#>>'{entitlements,apiCredits}')::numeric/100
      into account,organization,paid_until,allowance
      from public.developer_billing_keys k
      join public.developer_account_owners d on d.account_id=k.account_id
      join public.enterprise_developer_credit_links l on l.account_id=d.account_id
      join public.organization_members m on m.organization_id=l.organization_id and m.user_id=d.owner_id
      join public.enterprise_workspace_contracts c on c.organization_id=l.organization_id
      join public.organizations o on o.id=l.organization_id and o.state='active'
      join public.kova_enterprise_sales s on s.organization_id=l.organization_id
      where k.id=p_key and k.enabled and k.revoked_at is null and k.expires_at>now()
        and m.role='owner' and m.revoked_at is null and c.state='active' and s.state='active'
        and c.valid_until>now() and s.active_until>now() and s.active_until=c.valid_until
        and s.stripe_subscription_id is not null and s.stripe_environment='live'
        and c.plan->>'interval'='month' and c.plan->>'currency'='usd' and c.plan#>>'{entitlements,creditReset}'='monthly'
        and jsonb_typeof(c.plan#>'{entitlements,apiCredits}')='number'
      for share of c,o,m;
    if allowance > 0 then
      select coalesce(sum(coalesce(a.spent_amount,a.reserved_amount)),0) into used
        from public.enterprise_developer_credit_allocations a
        where a.organization_id=organization and a.period_end=paid_until;
      grant_amount := least(quoted,greatest(allowance-used,0));
      if grant_amount>0 then
        update public.developer_credit_accounts
          set available_amount=available_amount+grant_amount where id=account
          returning available_amount into balance;
      end if;
    end if;
  end if;
  admitted := kova_private.admit_developer_billing(p_key,p_request_key,p_fingerprint,p_provider,p_model,p_capability,p_version,p_quote,p_limits);
  if grant_amount>0 then
    if admitted->>'decision' is distinct from 'admitted' then
      raise exception 'enterprise_developer_credit_admission_conflict';
    end if;
    insert into public.enterprise_developer_credit_allocations(request_id,organization_id,period_end,reserved_amount)
      values((admitted->>'request_id')::uuid,organization,paid_until,grant_amount);
    insert into public.developer_credit_ledger(account_id,request_id,entry_type,amount,balance_after,funding_source,metadata)
      values(account,(admitted->>'request_id')::uuid,'promotion',grant_amount,balance,'enterprise_monthly',
        jsonb_build_object('organizationId',organization,'periodEnd',paid_until));
  end if;
  return admitted;
end
$$;

alter function public.dispatch_developer_billing(uuid,uuid) set schema kova_private;
create function public.dispatch_developer_billing(p_request uuid,p_lease uuid)
returns boolean language plpgsql security invoker set search_path='' as $$
begin
  perform pg_advisory_xact_lock(hashtextextended('developer_billing',0));
  if exists (select 1 from public.enterprise_developer_credit_allocations where request_id=p_request)
  and not exists (
    select 1 from public.enterprise_developer_credit_allocations a
    join public.enterprise_workspace_contracts c using(organization_id)
    join public.kova_enterprise_sales s using(organization_id)
    join public.enterprise_developer_credit_links l using(organization_id)
    join public.developer_account_owners d on d.account_id=l.account_id
    join public.organizations o on o.id=l.organization_id
    where a.request_id=p_request and
      c.state='active' and s.state='active' and o.state='active'
        and c.valid_until=a.period_end and s.active_until=a.period_end and a.period_end>now()
        and s.stripe_subscription_id is not null and s.stripe_environment='live'
        and c.plan->>'interval'='month' and c.plan->>'currency'='usd'
        and exists(select 1 from public.organization_members m
          where m.organization_id=l.organization_id and m.user_id=d.owner_id
            and m.role='owner' and m.revoked_at is null)
  ) then return false; end if;
  return kova_private.dispatch_developer_billing(p_request,p_lease);
end
$$;

create function public.read_enterprise_developer_credits(p_owner uuid)
returns jsonb language sql stable security invoker set search_path='' as $$
  select coalesce(jsonb_agg(jsonb_build_object(
    'accountId', l.account_id, 'organizationId', c.organization_id, 'organizationName', o.name, 'periodEnd', s.active_until,
    'available', case when c.state='active' and s.state='active' and c.valid_until=s.active_until
      and c.valid_until>now() and s.stripe_subscription_id is not null and s.stripe_environment='live'
        and c.plan->>'interval'='month' and c.plan->>'currency'='usd'
      and c.plan#>>'{entitlements,creditReset}'='monthly'
      and jsonb_typeof(c.plan#>'{entitlements,apiCredits}')='number' then
      greatest((c.plan#>>'{entitlements,apiCredits}')::numeric/100-coalesce((
        select sum(coalesce(a.spent_amount,a.reserved_amount))
        from public.enterprise_developer_credit_allocations a
        where a.organization_id=c.organization_id and a.period_end=s.active_until
      ),0),0) else 0 end
  )), '[]'::jsonb)
  from public.enterprise_workspace_contracts c
  join public.organization_members m on m.organization_id=c.organization_id and m.user_id=p_owner
    and m.role='owner' and m.revoked_at is null
  join public.organizations o on o.id=c.organization_id and o.state='active'
  left join public.enterprise_developer_credit_links l on l.organization_id=c.organization_id
  left join public.developer_account_owners d on d.account_id=l.account_id and d.owner_id=p_owner
  left join public.kova_enterprise_sales s on s.organization_id=c.organization_id
  where d.account_id is not null or (
    l.account_id is null and c.state='active' and s.state='active' and c.valid_until=s.active_until
    and s.active_until>now() and s.stripe_subscription_id is not null and s.stripe_environment='live'
    and c.plan->>'interval'='month' and c.plan->>'currency'='usd'
    and c.plan#>>'{entitlements,creditReset}'='monthly'
    and jsonb_typeof(c.plan#>'{entitlements,apiCredits}')='number'
  )

$$;

create function kova_private.settle_enterprise_developer_credit()
returns trigger language plpgsql security invoker set search_path='' as $$
declare original numeric; applied numeric; remainder numeric; balance numeric;
begin
  if new.settlement_state not in ('settled','rejected') or new.settlement_state=old.settlement_state then
    return new;
  end if;
  select reserved_amount into original from public.enterprise_developer_credit_allocations
    where request_id=new.id and spent_amount is null for update;
  if not found then return new; end if;
  applied := least(original,coalesce(new.final_customer_charge,0));
  remainder := original-applied;
  if remainder>0 then
    update public.developer_credit_accounts set available_amount=available_amount-remainder
      where id=new.account_id returning available_amount into balance;
    insert into public.developer_credit_ledger(account_id,request_id,entry_type,amount,balance_after,funding_source)
      values(new.account_id,new.id,'adjustment',-remainder,balance,'enterprise_monthly');
  end if;
  update public.enterprise_developer_credit_allocations set spent_amount=applied where request_id=new.id;
  return new;
end
$$;

create trigger settle_enterprise_developer_credit after update of settlement_state on public.developer_api_requests
  for each row execute function kova_private.settle_enterprise_developer_credit();

revoke all on function public.link_enterprise_developer_credits(uuid,uuid,uuid),
  public.admit_developer_billing(uuid,text,text,text,text,text,uuid,jsonb,jsonb),
  public.dispatch_developer_billing(uuid,uuid),public.read_enterprise_developer_credits(uuid)
  from public,anon,authenticated;
grant execute on function public.link_enterprise_developer_credits(uuid,uuid,uuid),
  public.admit_developer_billing(uuid,text,text,text,text,text,uuid,jsonb,jsonb),
  public.dispatch_developer_billing(uuid,uuid),public.read_enterprise_developer_credits(uuid) to service_role;
revoke all on function kova_private.settle_enterprise_developer_credit() from public,anon,authenticated;
grant execute on function kova_private.settle_enterprise_developer_credit() to service_role;

commit;
