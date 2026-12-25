begin;

create table public.kova_enterprise_sales (
  request_id uuid primary key references public.kova_enterprise_requests(id) on delete restrict,
  state text not null default 'reviewing' check (state in (
    'reviewing','negotiating','offered','accepted','awaiting_payment','paid','active','suspended','canceled','rejected'
  )),
  revision bigint not null default 1 check (revision>0),
  proposal_id uuid unique,
  plan jsonb check (plan is null or (
    jsonb_typeof(plan)='object' and pg_column_size(plan)<=65536 and
    case when jsonb_typeof(plan->'seatCount')='number' then
      (plan->>'seatCount')::numeric between 1 and 100
      and scale((plan->>'seatCount')::numeric)=0
    else false end
  )),
  amount_cents integer check(amount_cents between 0 and 100000000),
  accepted_owner uuid references auth.users(id) on delete set null,
  checkout_id text unique,
  stripe_environment text check (stripe_environment in ('sandbox','live')),
  stripe_customer_id text,
  stripe_subscription_id text unique,
  organization_id uuid unique,
  active_until timestamptz,
  updated_at timestamptz not null default now()
);

create table public.kova_enterprise_sales_history (
  id bigint generated always as identity primary key,
  request_id uuid not null references public.kova_enterprise_sales(request_id) on delete restrict,
  action text not null check (length(action) between 1 and 50),
  actor uuid references auth.users(id) on delete set null,
  private_note text check (length(private_note)<=4000),
  source_id text unique,
  created_at timestamptz not null default now()
);
create index kova_enterprise_sales_history_request on public.kova_enterprise_sales_history(request_id,id desc);
alter table public.kova_enterprise_sales enable row level security;
alter table public.kova_enterprise_sales_history enable row level security;
revoke all on public.kova_enterprise_sales,public.kova_enterprise_sales_history from public,anon,authenticated;
grant select,insert,update on public.kova_enterprise_sales to service_role;
grant select,insert on public.kova_enterprise_sales_history to service_role;
grant usage,select on sequence public.kova_enterprise_sales_history_id_seq to service_role;

create table public.kova_enterprise_quote_emails (
  proposal_id uuid primary key,
  request_id uuid not null references public.kova_enterprise_sales(request_id) on delete restrict,
  recipient text not null check (length(recipient) between 3 and 254),
  state text not null default 'queued' check(state in ('queued','provider_accepted','delivered','failed','unconfirmed','withdrawn')),
  attempts integer not null default 0,
  provider_id text unique,
  next_attempt_at timestamptz not null default now(),
  first_attempt_at timestamptz,
  lease_id uuid,
  lease_until timestamptz,
  updated_at timestamptz not null default now()
);
create index kova_enterprise_quote_emails_due on public.kova_enterprise_quote_emails(next_attempt_at)
  where state in ('queued','provider_accepted');
alter table public.kova_enterprise_quote_emails enable row level security;
revoke all on public.kova_enterprise_quote_emails from public,anon,authenticated;
grant select,insert,update on public.kova_enterprise_quote_emails to service_role;

create function public.claim_kova_enterprise_quote_email()
returns jsonb language plpgsql security invoker set search_path='' as $$
declare claim public.kova_enterprise_quote_emails%rowtype;
begin
  update public.kova_enterprise_quote_emails set lease_id=gen_random_uuid(),
    lease_until=now()+interval '60 seconds',first_attempt_at=coalesce(first_attempt_at,now()),
    attempts=attempts+1,updated_at=now()
  where proposal_id=(
    select proposal_id from public.kova_enterprise_quote_emails
    where state in ('queued','provider_accepted') and next_attempt_at<=now()
      and (lease_until is null or lease_until<=now())
    order by next_attempt_at,proposal_id for update skip locked limit 1
  ) returning * into claim;
  if not found then return null; end if;
  return to_jsonb(claim);
end;
$$;
revoke all on function public.claim_kova_enterprise_quote_email() from public,anon,authenticated;
grant execute on function public.claim_kova_enterprise_quote_email() to service_role;

create function public.kova_enterprise_sales_apply(
  p_request uuid,p_revision bigint,p_action text,p_actor uuid,p_payload jsonb
) returns jsonb language plpgsql security invoker set search_path='' as $$
declare
  current_row public.kova_enterprise_sales%rowtype;
  request_row public.kova_enterprise_requests%rowtype;
  next_state text;
  contract_org uuid;
begin
  select * into strict request_row from public.kova_enterprise_requests where id=p_request;
  -- The first valid administrative write initializes the review.
  if p_action in ('proposal','note','reject') and p_revision=0 and p_actor is not null then
    insert into public.kova_enterprise_sales(request_id) values(p_request) on conflict do nothing;
    if not found then raise exception 'enterprise_sales_revision' using errcode='40001'; end if;
    p_revision:=1;
  end if;
  select * into strict current_row from public.kova_enterprise_sales where request_id=p_request for update;
  if p_action in ('stripe_paid','stripe_lifecycle') and exists(select 1 from public.kova_enterprise_sales_history where source_id=p_payload->>'eventId') then
    return to_jsonb(current_row);
  end if;
  if p_revision is distinct from current_row.revision then raise exception 'enterprise_sales_revision' using errcode='40001'; end if;
  if p_actor is null and p_action not in ('stripe_paid','stripe_lifecycle') then raise exception 'enterprise_sales_actor' using errcode='42501'; end if;

  if p_action='proposal' and current_row.state in ('reviewing','negotiating','offered','rejected') then
    update public.kova_enterprise_sales set
      state='negotiating',plan=p_payload->'plan',amount_cents=(p_payload->>'amountCents')::integer,
      proposal_id=gen_random_uuid(),accepted_owner=null where request_id=p_request;
  elsif p_action='offer' and current_row.state='negotiating' then
    update public.kova_enterprise_sales set state='offered' where request_id=p_request;
  elsif p_action='send_quote' and current_row.state='offered' then
    insert into public.kova_enterprise_quote_emails(proposal_id,request_id,recipient)
      values(current_row.proposal_id,p_request,request_row.email) on conflict do nothing;
    if not found then return to_jsonb(current_row); end if;
  elsif p_action='note' then
    if nullif(btrim(p_payload->>'note'),'') is null then raise exception 'enterprise_sales_note' using errcode='22023'; end if;
  elsif p_action='reject' and current_row.state in ('reviewing','negotiating','offered') then
    update public.kova_enterprise_sales set state='rejected' where request_id=p_request;
  elsif p_action='accept' and current_row.state='offered' then
    if kova_private.verified_auth_user_for_email(request_row.email) is distinct from p_actor then
      raise exception 'enterprise_sales_acceptor' using errcode='42501';
    end if;
    update public.kova_enterprise_sales set state='accepted',accepted_owner=p_actor where request_id=p_request;
  elsif p_action='checkout' and current_row.state='accepted' then
    if p_actor is distinct from current_row.accepted_owner then raise exception 'enterprise_sales_acceptor' using errcode='42501'; end if;
    update public.kova_enterprise_sales set state='awaiting_payment',checkout_id=p_payload->>'checkoutId',
      stripe_environment=p_payload->>'environment' where request_id=p_request;
  elsif p_action='checkout_expired' and current_row.state='awaiting_payment' then
    if current_row.checkout_id is distinct from p_payload->>'checkoutId'
      or current_row.accepted_owner is distinct from p_actor then
      raise exception 'enterprise_sales_payment_binding' using errcode='42501';
    end if;
    update public.kova_enterprise_sales set state='accepted',checkout_id=null,stripe_environment=null where request_id=p_request;
  elsif p_action='stripe_paid' and current_row.state in ('awaiting_payment','active','suspended') then
    if current_row.checkout_id is distinct from p_payload->>'checkoutId'
      or current_row.stripe_environment is distinct from p_payload->>'environment'
      or (current_row.stripe_subscription_id is not null and current_row.stripe_subscription_id is distinct from p_payload->>'subscriptionId')
      or (current_row.stripe_customer_id is not null and current_row.stripe_customer_id is distinct from p_payload->>'customerId')
      or (p_payload->>'activeUntil') is null
      or (p_payload->>'activeUntil')::timestamptz<=now()
      or coalesce(p_payload->>'subscriptionId','') !~ '^sub_[A-Za-z0-9_]+$'
      or coalesce(p_payload->>'customerId','') !~ '^cus_[A-Za-z0-9_]+$' then
      raise exception 'enterprise_sales_payment_binding' using errcode='42501';
    end if;
    if current_row.organization_id is null then
      contract_org:=gen_random_uuid();
      perform public.activate_enterprise_workspace(
        contract_org,current_row.accepted_owner,current_row.plan->>'organizationName',
        (current_row.plan->>'seatCount')::integer,current_row.plan,current_row.accepted_owner,request_row.email,
        (p_payload->>'activeUntil')::timestamptz
      );
    else
      contract_org:=current_row.organization_id;
      update public.enterprise_workspace_contracts set state='active',revision=revision+1,
        valid_until=greatest(valid_until,(p_payload->>'activeUntil')::timestamptz),updated_at=now()
        where organization_id=contract_org;
    end if;
    update public.kova_enterprise_sales set state='active',organization_id=contract_org,
      stripe_customer_id=p_payload->>'customerId',stripe_subscription_id=p_payload->>'subscriptionId',
      active_until=greatest(current_row.active_until,(p_payload->>'activeUntil')::timestamptz)
      where request_id=p_request;
  elsif p_action='stripe_lifecycle' and current_row.state in ('active','suspended') then
    if current_row.stripe_environment is distinct from p_payload->>'environment'
      or current_row.stripe_customer_id is distinct from p_payload->>'customerId'
      or current_row.stripe_subscription_id is distinct from p_payload->>'subscriptionId'
      or coalesce(p_payload->>'state','') not in ('suspended','canceled') then
      raise exception 'enterprise_sales_payment_binding' using errcode='42501';
    end if;
    next_state:=p_payload->>'state';
    update public.enterprise_workspace_contracts set state=next_state,revision=revision+1,
      valid_until=case when next_state='canceled' then least(valid_until,now()) else valid_until end,updated_at=now()
      where organization_id=current_row.organization_id;
    update public.kova_enterprise_sales set state=next_state,
      active_until=case when next_state='canceled' then least(active_until,now()) else active_until end
      where request_id=p_request;
  elsif p_action='activate_contract' and current_row.state='accepted' then
    if length(btrim(coalesce(p_payload->>'note',''))) < 10 then
      raise exception 'enterprise_sales_contract_reference' using errcode='22023';
    end if;
    contract_org:=gen_random_uuid();
    perform public.activate_enterprise_workspace(
      contract_org,current_row.accepted_owner,current_row.plan->>'organizationName',
      (current_row.plan->>'seatCount')::integer,current_row.plan,p_actor,request_row.email,
      now()+make_interval(months=>(current_row.plan->>'contractMonths')::integer)
    );
    update public.kova_enterprise_sales set state='active',organization_id=contract_org,
      active_until=now()+make_interval(months=>(current_row.plan->>'contractMonths')::integer)
      where request_id=p_request;
  elsif p_action in ('amend_contract','renew_contract') and current_row.state in ('active','suspended')
    and current_row.organization_id is not null and current_row.stripe_subscription_id is null then
    if length(btrim(coalesce(p_payload->>'note',''))) < 10 then
      raise exception 'enterprise_sales_contract_reference' using errcode='22023';
    end if;
    perform 1 from public.organizations where id=current_row.organization_id for update;
    update public.enterprise_workspace_contracts set plan=p_payload->'plan',
      seat_count=(p_payload->'plan'->>'seatCount')::integer,revision=revision+1,updated_at=now(),
      state=case when p_action='renew_contract' then 'active' else state end,
      valid_until=case when p_action='renew_contract' then greatest(now(),valid_until)
        +make_interval(months=>(p_payload->'plan'->>'contractMonths')::integer) else valid_until end
      where organization_id=current_row.organization_id returning valid_until into current_row.active_until;
    update public.organizations set name=p_payload->'plan'->>'organizationName',updated_at=now(),revision=revision+1
      where id=current_row.organization_id;
    update public.kova_enterprise_sales set plan=p_payload->'plan',amount_cents=(p_payload->>'amountCents')::integer,
      active_until=current_row.active_until,
      state=case when p_action='renew_contract' then 'active' else state end where request_id=p_request;
  elsif p_action in ('suspend','cancel','resume') and current_row.organization_id is not null
    and current_row.stripe_subscription_id is null
    and current_row.state in ('active','suspended') then
    next_state:=case p_action when 'suspend' then 'suspended' when 'cancel' then 'canceled' else 'active' end;
    update public.enterprise_workspace_contracts set state=next_state,revision=revision+1
      where organization_id=current_row.organization_id;
    update public.kova_enterprise_sales set state=next_state where request_id=p_request;
  else
    raise exception 'enterprise_sales_transition' using errcode='22023';
  end if;

  insert into public.kova_enterprise_sales_history(request_id,action,actor,private_note,source_id)
  values(p_request,p_action,p_actor,p_payload->>'note',case when p_action in ('stripe_paid','stripe_lifecycle') then p_payload->>'eventId' end);
  update public.kova_enterprise_sales set revision=revision+1,updated_at=now() where request_id=p_request returning * into current_row;
  return to_jsonb(current_row);
end;
$$;
revoke all on function public.kova_enterprise_sales_apply(uuid,bigint,text,uuid,jsonb) from public,anon,authenticated;
grant execute on function public.kova_enterprise_sales_apply(uuid,bigint,text,uuid,jsonb) to service_role;

commit;
