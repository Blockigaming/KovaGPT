-- User-requested immediate deletion: an optional, separately confirmed path
-- alongside 30-day recovery. The API must verify fresh, signed Auth AMR claims
-- before calling this service-only function. No user/browser SQL grant; the
-- existing administrator-only acceleration remains unchanged.
create table kova_private.user_immediate_deletion_requests (
  user_id uuid primary key references public.kova_policy_accounts(user_id),
  requested_at timestamptz not null default clock_timestamp(),
  authenticated_at timestamptz not null
);
alter table kova_private.user_immediate_deletion_requests enable row level security;
revoke all on table kova_private.user_immediate_deletion_requests from public, anon, authenticated, service_role;
grant select,insert on table kova_private.user_immediate_deletion_requests to service_role;

create function public.kova_policy_request_user_immediate_deletion(
  p_user uuid, p_confirmation uuid, p_authenticated_at timestamptz
) returns jsonb language plpgsql security invoker set search_path='' as $$
declare a public.kova_policy_accounts%rowtype; stamp timestamptz;
begin
  if p_user is null or p_confirmation is distinct from p_user
     or p_authenticated_at is null
     or p_authenticated_at<clock_timestamp()-interval '5 minutes'
     or p_authenticated_at>clock_timestamp()+interval '30 seconds'
     then raise exception 'account_immediate_deletion_confirmation_required' using errcode='22023'; end if;
  a:=kova_private.kova_policy_lock_account(p_user,true);
  if a.state='active' then
    stamp:=clock_timestamp();
    update public.kova_policy_accounts set state='scheduled',scheduled_at=stamp,
      recover_until=stamp+interval '720 hours' where user_id=p_user returning * into a;
  end if;
  -- Both the marker and scheduled state commit atomically under the existing
  -- Auth/account lock. Never move or remove an existing deletion fence.
  if a.state='scheduled' then
    insert into kova_private.user_immediate_deletion_requests(user_id,authenticated_at)
      values(p_user,p_authenticated_at) on conflict(user_id) do nothing;
  end if;
  return public.kova_policy_account_status(p_user);
end;
$$;
revoke all on function public.kova_policy_request_user_immediate_deletion(uuid,uuid,timestamptz) from public,anon,authenticated;
grant execute on function public.kova_policy_request_user_immediate_deletion(uuid,uuid,timestamptz) to service_role;

create or replace function public.kova_policy_account_status(p_user uuid)
returns jsonb language plpgsql security invoker set search_path='' as $$
declare a public.kova_policy_accounts%rowtype;
begin
  a:=kova_private.kova_policy_lock_account(p_user,true);
  return jsonb_build_object('state',case when a.state='scheduled' and
    (exists(select 1 from kova_private.admin_immediate_deletion_requests where user_id=p_user)
      or exists(select 1 from kova_private.user_immediate_deletion_requests where user_id=p_user))
    then 'finalizing' else a.state end,'scheduledAt',a.scheduled_at,'recoverUntil',a.recover_until);
end;
$$;

create or replace function public.kova_policy_recover_deletion(p_user uuid)
returns jsonb language plpgsql security invoker set search_path='' as $$
declare a public.kova_policy_accounts%rowtype;
begin
  a:=kova_private.kova_policy_lock_account(p_user,true);
  if a.state='finalizing' or (a.state='scheduled' and a.recover_until<=clock_timestamp())
     or exists(select 1 from public.account_deletion_fences where user_id=p_user)
     or (exists(select 1 from kova_private.admin_immediate_deletion_requests where user_id=p_user)
      or exists(select 1 from kova_private.user_immediate_deletion_requests where user_id=p_user))
     then raise exception 'account_policy_recovery_closed'; end if;
  if a.state='scheduled' then update public.kova_policy_accounts set state='active',scheduled_at=null,recover_until=null where user_id=p_user; end if;
  return public.kova_policy_account_status(p_user);
end;
$$;

create or replace function public.kova_policy_due_deletions(p_limit integer)
returns jsonb language plpgsql security invoker set search_path='' as $$
begin
  if p_limit is null or p_limit<1 or p_limit>2 then raise exception 'account_policy_limit_invalid'; end if;
  return coalesce((select jsonb_agg(user_id) from (
    select a.user_id from public.kova_policy_accounts a
    left join kova_private.admin_immediate_deletion_requests r on r.user_id=a.user_id
    left join kova_private.user_immediate_deletion_requests u on u.user_id=a.user_id
    where (a.state='scheduled' and (a.recover_until<=clock_timestamp() or r.user_id is not null or u.user_id is not null))
      or (a.state='finalizing' and a.lease_until<=clock_timestamp())
    order by least(coalesce(r.requested_at,a.recover_until),coalesce(u.requested_at,a.recover_until),a.recover_until),a.user_id limit p_limit) q),'[]'::jsonb);
end;
$$;

create or replace function public.kova_policy_begin_finalization(p_user uuid)
returns jsonb language plpgsql security invoker set search_path='' as $$
declare a public.kova_policy_accounts%rowtype; customers jsonb;
begin
  a:=kova_private.kova_policy_lock_account(p_user,true);
  if a.state not in ('scheduled','finalizing') or (a.recover_until>clock_timestamp()
     and not (exists(select 1 from kova_private.admin_immediate_deletion_requests where user_id=p_user)
      or exists(select 1 from kova_private.user_immediate_deletion_requests where user_id=p_user)))
     then raise exception 'account_policy_recovery_open'; end if;
  if a.state='finalizing' and a.lease_until>clock_timestamp() then raise exception 'account_policy_finalization_busy'; end if;
  if exists(select 1 from public.kova_policy_customer_bindings where user_id=p_user and stripe_customer_id is null)
     or exists(select 1 from public.kova_policy_checkout_claims where user_id=p_user and state in ('pending','open')) then
    raise exception 'billing_policy_checkout_reconciliation_pending';
  end if;
  -- The durable fence remains mandatory after the recovery period or a recorded, explicit immediate-deletion request.
  insert into public.account_deletion_fences(user_id) values(p_user) on conflict(user_id) do nothing;
  update public.kova_policy_accounts set state='finalizing',attempt_id=gen_random_uuid(),
    lease_until=clock_timestamp()+interval '120 seconds',confirmed_at=null where user_id=p_user returning * into a;
  select coalesce(jsonb_agg(jsonb_build_object('environment',environment,'customerId',stripe_customer_id,
    'retiredAt',retired_at) order by environment),'[]'::jsonb) into customers
    from public.kova_policy_customer_bindings where user_id=p_user and stripe_customer_id is not null;
  return jsonb_build_object('state','finalizing','attemptId',a.attempt_id,'leaseUntil',a.lease_until,'customers',customers);
end;
$$;

revoke all on function public.kova_policy_account_status(uuid), public.kova_policy_recover_deletion(uuid),
  public.kova_policy_due_deletions(integer), public.kova_policy_begin_finalization(uuid) from public, anon, authenticated;
grant execute on function public.kova_policy_account_status(uuid), public.kova_policy_recover_deletion(uuid),
  public.kova_policy_due_deletions(integer), public.kova_policy_begin_finalization(uuid) to service_role;
