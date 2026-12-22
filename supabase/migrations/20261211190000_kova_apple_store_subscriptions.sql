-- Apple transactions are independent of Stripe records. Only the service may
-- reconcile cryptographically verified, current App Store Server API responses.
create table kova_private.apple_store_accounts (
  user_id uuid primary key references auth.users(id) on delete cascade,
  account_token uuid not null unique default gen_random_uuid(),
  created_at timestamptz not null default now()
);
create table kova_private.apple_store_subscriptions (
  environment text not null check(environment in ('Production','Sandbox')),
  original_transaction_id text not null check(original_transaction_id ~ '^[0-9]{1,64}$'),
  user_id uuid not null references auth.users(id) on delete cascade,
  account_token uuid not null references kova_private.apple_store_accounts(account_token) on delete cascade,
  transaction_id text not null check(transaction_id ~ '^[0-9]{1,64}$'),
  product_id text not null check(length(product_id) between 1 and 200),
  tier text not null check(tier in ('plus','pro')),
  status integer not null check(status between 1 and 5),
  expires_at timestamptz not null,
  revoked boolean not null,
  signed_at timestamptz not null,
  checked_at timestamptz not null,
  observation bigint not null check(observation > 0),
  primary key(environment,original_transaction_id)
);
create index apple_store_user_subscriptions on kova_private.apple_store_subscriptions(user_id);
alter table kova_private.apple_store_accounts enable row level security;
alter table kova_private.apple_store_subscriptions enable row level security;
revoke all on kova_private.apple_store_accounts,kova_private.apple_store_subscriptions from public,anon,authenticated;
grant all on kova_private.apple_store_accounts,kova_private.apple_store_subscriptions to service_role;
create sequence kova_private.apple_store_observation_sequence;
revoke all on sequence kova_private.apple_store_observation_sequence from public,anon,authenticated,service_role;

create function public.apple_store_next_observation() returns bigint
language sql security definer set search_path='' as $$
  select nextval('kova_private.apple_store_observation_sequence');
$$;

create function public.apple_store_account_context(p_user_id uuid,p_create boolean default false)
returns jsonb language plpgsql security definer set search_path='' as $$
declare token uuid;
begin
  if p_create then
    perform 1 from auth.users where id=p_user_id for update;
    if not found then raise exception 'apple_store_account_unavailable'; end if;
    if exists(select 1 from public.account_deletion_fences where user_id=p_user_id)
      or exists(select 1 from public.banned_users where user_id=p_user_id) then
      raise exception 'apple_store_account_unavailable';
    end if;
    insert into kova_private.apple_store_accounts(user_id) values(p_user_id) on conflict(user_id) do nothing;
  end if;
  select account_token into token from kova_private.apple_store_accounts where user_id=p_user_id;
  return jsonb_build_object('userId',p_user_id,'accountToken',token,'subscriptions',coalesce((
    select jsonb_agg(jsonb_build_object('originalTransactionId',s.original_transaction_id,
      'environment',s.environment,'status',s.status,'expiresAt',s.expires_at,
      'checkedAt',s.checked_at,'tier',s.tier,'revoked',s.revoked) order by s.original_transaction_id)
    from kova_private.apple_store_subscriptions s where s.user_id=p_user_id
  ),'[]'::jsonb));
end $$;

create function public.apple_store_refresh_context(p_user_id uuid) returns jsonb
language sql stable security definer set search_path='' as $$
  select coalesce(jsonb_agg(public.apple_store_account_context(u.id,false)),'[]'::jsonb)
  from (select p_user_id id union select public.family_owner_of(p_user_id)) u where u.id is not null;
$$;

create function public.apple_store_owner(p_account_token uuid) returns uuid
language sql stable security definer set search_path='' as $$
  select a.user_id from kova_private.apple_store_accounts a
  where a.account_token=p_account_token
    and not exists(select 1 from public.account_deletion_fences f where f.user_id=a.user_id)
    and not exists(select 1 from public.banned_users b where b.user_id=a.user_id);
$$;

create function public.apple_store_apply_subscription(
  p_user_id uuid,p_account_token uuid,p_environment text,p_original_transaction_id text,
  p_transaction_id text,p_product_id text,p_tier text,p_status integer,p_expires_at timestamptz,
  p_revoked boolean,p_signed_at timestamptz,p_observation bigint
) returns boolean language plpgsql security definer set search_path='' as $$
declare existing kova_private.apple_store_subscriptions;
begin
  -- Use the same auth row lock as deletion before touching the subscription.
  perform 1 from auth.users where id=p_user_id for update;
  if not found or exists(select 1 from public.account_deletion_fences where user_id=p_user_id)
    or exists(select 1 from public.banned_users where user_id=p_user_id) then
    raise exception 'apple_store_account_unavailable';
  end if;
  if not exists(select 1 from kova_private.apple_store_accounts
      where user_id=p_user_id and account_token=p_account_token) then
    raise exception 'apple_store_account_mismatch';
  end if;
  if p_signed_at>now()+interval '1 minute' or p_expires_at>now()+interval '400 days'
    or p_signed_at is null or p_expires_at is null or p_observation is null or p_observation<=0
    or p_revoked is null then raise exception 'apple_store_invalid_observation'; end if;
  select * into existing from kova_private.apple_store_subscriptions
    where environment=p_environment and original_transaction_id=p_original_transaction_id for update;
  if existing.user_id is not null then
    if existing.user_id<>p_user_id or existing.account_token<>p_account_token then
      raise exception 'apple_store_account_mismatch';
    end if;
    if existing.observation>=p_observation or existing.signed_at>p_signed_at
      or (existing.revoked and not p_revoked and existing.signed_at>=p_signed_at) then return false; end if;
  end if;
  insert into kova_private.apple_store_subscriptions(environment,original_transaction_id,user_id,
    account_token,transaction_id,product_id,tier,status,expires_at,revoked,signed_at,checked_at,observation)
  values(p_environment,p_original_transaction_id,p_user_id,p_account_token,p_transaction_id,
    p_product_id,p_tier,p_status,p_expires_at,p_revoked,p_signed_at,clock_timestamp(),p_observation)
  on conflict(environment,original_transaction_id) do update set
    transaction_id=excluded.transaction_id,product_id=excluded.product_id,tier=excluded.tier,
    status=excluded.status,expires_at=excluded.expires_at,revoked=excluded.revoked,
    signed_at=excluded.signed_at,checked_at=excluded.checked_at,observation=excluded.observation
  where apple_store_subscriptions.user_id=excluded.user_id
    and apple_store_subscriptions.account_token=excluded.account_token
    and apple_store_subscriptions.observation<excluded.observation;
  if not found then raise exception 'apple_store_account_mismatch'; end if;
  return true;
end $$;

revoke all on function public.apple_store_next_observation(),
  public.apple_store_account_context(uuid,boolean),public.apple_store_refresh_context(uuid),
  public.apple_store_owner(uuid),
  public.apple_store_apply_subscription(uuid,uuid,text,text,text,text,text,integer,timestamptz,boolean,timestamptz,bigint)
  from public,anon,authenticated;
grant execute on function public.apple_store_next_observation(),
  public.apple_store_account_context(uuid,boolean),public.apple_store_refresh_context(uuid),
  public.apple_store_owner(uuid),
  public.apple_store_apply_subscription(uuid,uuid,text,text,text,text,text,integer,timestamptz,boolean,timestamptz,bigint)
  to service_role;

-- Preserve the existing Stripe ambiguity rules. Fresh Apple entitlements only
-- contribute when the existing Stripe registry resolves consistently.
create or replace function public.billing_user_plan_tier(_user_id uuid)
returns text language sql stable security definer set search_path=public,pg_temp as $$
  with active_live_subscriptions as (
    select subscription.price_id from public.subscriptions subscription
    where subscription.user_id=_user_id and subscription.environment='live'
      and subscription.status in ('active','trialing','past_due','canceled')
      and subscription.current_period_end>now()
  ), resolution as (
    select count(*) subscription_count,count(mapping.tier) mapped_count,
      count(distinct mapping.tier) distinct_tier_count,min(mapping.tier) resolved_tier
    from active_live_subscriptions subscription left join public.billing_plan_tiers mapping
      on mapping.environment='live' and mapping.stripe_price_id=subscription.price_id
  ), apple as (
    select case when bool_or(s.tier='pro') then 'pro' when bool_or(s.tier='plus') then 'plus' else 'free' end tier
    from kova_private.apple_store_subscriptions s
    where s.user_id=_user_id and s.environment='Production' and s.status in (1,4)
      and not s.revoked and s.expires_at>now() and s.checked_at>now()-interval '15 minutes'
      and not exists(select 1 from public.account_deletion_fences f where f.user_id=_user_id)
      and not exists(select 1 from public.banned_users b where b.user_id=_user_id)
  )
  select case
    when subscription_count>0 and (mapped_count<>subscription_count or distinct_tier_count<>1) then 'free'
    when resolved_tier='pro' or apple.tier='pro' then 'pro'
    when resolved_tier='plus' or apple.tier='plus' then 'plus'
    else 'free' end
  from resolution cross join apple;
$$;
revoke execute on function public.billing_user_plan_tier(uuid) from public,anon,authenticated;
grant execute on function public.billing_user_plan_tier(uuid) to service_role;
