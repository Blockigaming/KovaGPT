-- Durable, owner-scoped budget notifications. No prices or limits are changed.
create table public.developer_limit_alerts_v1 (
  account_id uuid not null references public.developer_account_owners(account_id) on delete cascade,
  scope_type text not null check(scope_type in ('organization','project','key')),
  scope_id uuid not null,
  metric text not null check(metric in ('daily','monthly','concurrent')),
  period_start date not null,
  threshold integer not null check(threshold in (80,100)),
  created_at timestamptz not null default now(),
  delivered_at timestamptz,
  primary key(account_id,scope_type,scope_id,metric,period_start,threshold)
);
alter table public.developer_limit_alerts_v1 enable row level security;
revoke all on public.developer_limit_alerts_v1 from public,anon,authenticated;
grant select,insert,update,delete on public.developer_limit_alerts_v1 to service_role;
create index developer_limit_alerts_due_v1_idx on public.developer_limit_alerts_v1(created_at) where delivered_at is null;

-- Admission already holds the billing lock. Observe the same reserved/settled
-- amounts and concurrency states, including the newly inserted reservation.
create function public.capture_developer_limit_alerts_v1() returns trigger
language plpgsql security invoker set search_path='' as $$
declare b public.developer_billing_limits%rowtype; day_start date; month_start date;
  used_day numeric; used_month numeric; inflight bigint; item record; level integer;
begin
  if new.settlement_state<>'reserved' or not exists(select 1 from public.developer_account_owners where account_id=new.account_id) then return new; end if;
  day_start:=(new.created_at at time zone 'UTC')::date;
  month_start:=date_trunc('month',day_start::timestamp)::date;
  for b in select * from public.developer_billing_limits where account_id=new.account_id and
    ((scope_type='organization' and scope_id=new.organization_id) or (scope_type='project' and scope_id=new.project_id) or (scope_type='key' and scope_id=new.api_key_id)) loop
    select coalesce(sum(case when created_at>=day_start::timestamp at time zone 'UTC' then
      case when settlement_state='settled' then final_customer_charge else maximum_reserved_charge end else 0 end),0),
      coalesce(sum(case when created_at>=month_start::timestamp at time zone 'UTC' then
      case when settlement_state='settled' then final_customer_charge else maximum_reserved_charge end else 0 end),0),
      count(*) filter(where settlement_state in ('reserved','dispatched','uncertain','reconciliation_required'))
      into used_day,used_month,inflight from public.developer_api_requests where account_id=new.account_id and settlement_state<>'rejected'
      and (b.scope_type='organization' or (b.scope_type='project' and project_id=b.scope_id) or (b.scope_type='key' and api_key_id=b.scope_id));
    for item in select * from (values ('daily',day_start,used_day,b.daily_limit),('monthly',month_start,used_month,b.monthly_limit),('concurrent',day_start,inflight::numeric,b.concurrent_limit::numeric)) v(metric,period_start,used,ceiling) loop
      level:=case when item.used>=item.ceiling then 100 when item.metric<>'concurrent' and item.used>=item.ceiling*0.8 then 80 else null end;
      if level is not null and not exists(select 1 from public.developer_limit_alerts_v1 a where a.account_id=new.account_id and a.scope_type=b.scope_type and a.scope_id=b.scope_id and a.metric=item.metric and a.period_start=item.period_start and a.threshold>=level) then
        insert into public.developer_limit_alerts_v1(account_id,scope_type,scope_id,metric,period_start,threshold) values(new.account_id,b.scope_type,b.scope_id,item.metric,item.period_start,level) on conflict do nothing;
      end if;
    end loop;
  end loop;
  return new;
end $$;
revoke all on function public.capture_developer_limit_alerts_v1() from public,anon,authenticated;
grant execute on function public.capture_developer_limit_alerts_v1() to service_role;
create trigger developer_limit_alerts_capture_v1 after insert on public.developer_api_requests for each row execute function public.capture_developer_limit_alerts_v1();

-- Delivery and acknowledgement are atomic; failed transactions leave the
-- obligation pending. Recheck ownership, deletion fences and preferences.
create function public.deliver_developer_limit_alerts_v1(p_limit integer default 25) returns integer
language plpgsql security invoker set search_path='' as $$
declare a public.developer_limit_alerts_v1%rowtype; recipient uuid; delivered integer:=0;
begin
  for a in select * from public.developer_limit_alerts_v1 where delivered_at is null order by created_at,account_id,scope_type,scope_id,metric,period_start,threshold limit greatest(1,least(coalesce(p_limit,25),100)) for update skip locked loop
    select owner_id into recipient from public.developer_account_owners where account_id=a.account_id;
    if recipient is not null and a.created_at>now()-interval '30 days'
      and kova_private.auth_user_exists(recipient) and not exists(select 1 from public.account_deletion_fences where user_id=recipient)
      and not exists(select 1 from public.notification_preferences where user_id=recipient and (not in_app_enabled or categories->'billing'='false'::jsonb)) then
      insert into public.app_notifications(owner_id,type,title,safe_preview,action_url,source_entity,delivery_state)
        values(recipient,'usage_threshold','Developer usage limit',initcap(a.scope_type)||' '||a.metric||' limit reached '||a.threshold::text||'%. Includes reserved usage where applicable; review your spending limits.','/developers/console?section=limits',
          'developer_limit:'||a.account_id::text||':'||a.scope_type||':'||a.scope_id::text||':'||a.metric||':'||a.period_start::text||':'||a.threshold::text,'delivered');
      delivered:=delivered+1;
    end if;
    update public.developer_limit_alerts_v1 set delivered_at=now() where account_id=a.account_id and scope_type=a.scope_type and scope_id=a.scope_id and metric=a.metric and period_start=a.period_start and threshold=a.threshold;
  end loop;
  delete from public.developer_limit_alerts_v1 where (account_id,scope_type,scope_id,metric,period_start,threshold) in
    (select account_id,scope_type,scope_id,metric,period_start,threshold from public.developer_limit_alerts_v1 where delivered_at is not null and created_at<now()-interval '90 days' order by created_at limit 100 for update skip locked);
  return delivered;
end $$;
revoke all on function public.deliver_developer_limit_alerts_v1(integer) from public,anon,authenticated;
grant execute on function public.deliver_developer_limit_alerts_v1(integer) to service_role;
