-- Forward migration. No jobs, credentials, runtime activation or existing schedules change.
alter table public.scheduled_tasks drop constraint scheduled_tasks_repeat_check,
 add constraint scheduled_tasks_repeat_check check (
   repeat in ('none','hourly','every_30_minutes','every_15_minutes','daily','weekly','monthly')
 );

-- A task keeps its original elapsed-time grid through DST, late completion and resume.
-- Do not replay missed intervals. Calendar schedules still follow local wall time.
create or replace function kova_private.next_task_occurrence(
  p_anchor timestamp,p_repeat text,p_zone text,p_after timestamptz
) returns timestamptz language plpgsql stable security invoker set search_path='' as $$
declare
  n integer; candidate timestamptz; local_after timestamp; step integer;
  stride interval := case p_repeat when 'hourly' then interval '1 hour'
    when 'every_30_minutes' then interval '30 minutes' when 'every_15_minutes' then interval '15 minutes' end;
begin
  if p_repeat='none' then return null; end if;
  if p_anchor is null or p_after is null or p_repeat is null or
     (stride is null and p_repeat not in ('daily','weekly','monthly')) or
     not exists(select 1 from pg_timezone_names where name=p_zone) then
    raise exception 'task_schedule_invalid' using errcode='22023';
  end if;
  if stride is not null then
    candidate := date_trunc('milliseconds',p_anchor at time zone p_zone);
    if candidate > p_after then return candidate; end if;
    return date_bin(stride, p_after, candidate) + stride;
  end if;
  local_after:=p_after at time zone p_zone;
  if p_repeat='monthly' then
    n:=greatest(0,(extract(year from local_after)::integer-extract(year from p_anchor)::integer)*12+extract(month from local_after)::integer-extract(month from p_anchor)::integer);
  else
    n:=greatest(0,(local_after::date-p_anchor::date)/(case when p_repeat='weekly' then 7 else 1 end));
  end if;
  for step in 0..3 loop
    candidate:=(p_anchor+case p_repeat when 'monthly' then make_interval(months=>n+step) when 'weekly' then make_interval(days=>(n+step)*7) else make_interval(days=>n+step) end) at time zone p_zone;
    if candidate>p_after then return candidate; end if;
  end loop;
  raise exception 'task_schedule_invalid' using errcode='22023';
end$$;

create function kova_private.task_repeat_allowed(tier text, frequency text)
returns boolean language sql immutable security invoker set search_path='' as $$
  select coalesce(case
    when frequency in ('none','daily','weekly','monthly','hourly') then tier in ('free','plus','pro')
    when frequency='every_30_minutes' then tier in ('plus','pro')
    when frequency='every_15_minutes' then tier='pro'
    else false end,false)
$$;
-- Keep the operator's adjustable budget. At the existing baseline of 20,
-- allow 24/48/300 logical runs shared by all tasks per account per UTC day.
create function kova_private.task_daily_limit(tier text, baseline integer)
returns integer language sql immutable security invoker set search_path='' as $$
  select case tier when 'free' then baseline*6/5 when 'plus' then baseline*12/5
    when 'pro' then baseline*15 else 0 end
$$;
revoke all on function kova_private.task_repeat_allowed(text,text),kova_private.task_daily_limit(text,integer) from public,anon,authenticated;
grant execute on function kova_private.task_repeat_allowed(text,text),kova_private.task_daily_limit(text,integer) to service_role;

-- A task deletion cascades to its runs. Keep only today's count on the
-- existing private deletion receipt so deletion cannot replenish the budget.
alter table public.scheduled_task_mutation_receipts
  add column deleted_runs_today integer not null default 0 check (deleted_runs_today>=0);
create index scheduled_task_deleted_usage on public.scheduled_task_mutation_receipts(user_id,created_at)
  where deleted_runs_today>0;
create function kova_private.task_runs_today(account_id uuid)
returns bigint language sql stable security invoker set search_path='' as $$
  select (select count(*) from public.scheduled_task_runs
          where user_id=account_id and started_at>=date_trunc('day',now(),'UTC'))
       + coalesce((select sum(deleted_runs_today) from public.scheduled_task_mutation_receipts
          where user_id=account_id and deleted_runs_today>0 and created_at>=date_trunc('day',now(),'UTC')),0)
$$;
revoke all on function kova_private.task_runs_today(uuid) from public,anon,authenticated;
grant execute on function kova_private.task_runs_today(uuid) to service_role;

-- Patch only verified fragments so the deployment's existing account fences,
-- plan caps, mutation receipts, event handling and service grants are preserved.
do $upgrade$
declare
  change record; body text;
  mutate regprocedure := 'public.mutate_scheduled_task(uuid,uuid,uuid,bigint,text,jsonb,text)'::regprocedure;
  claim regprocedure := 'public.claim_due_scheduled_tasks(text,integer,integer)'::regprocedure;
  admission regprocedure := 'public.begin_scheduled_task_run(uuid,text,timestamptz,text)'::regprocedure;
  dispatch regprocedure := 'public.scheduled_task_check_execution(uuid,text)'::regprocedure;
  plan_test text := $old$public.effective_user_plan_tier(task.user_id) not in('free','plus','pro')$old$;
  cadence_test text := 'not kova_private.task_repeat_allowed(public.effective_user_plan_tier(task.user_id),task.repeat)';
  old_count text := $old$(select count(*) from public.scheduled_task_runs where user_id=task.user_id and started_at>=date_trunc('day',now() at time zone 'UTC') at time zone 'UTC')$old$;
  new_count text := 'kova_private.task_runs_today(task.user_id)';
  old_limit text := $old$greatest(1,floor(%s * case public.effective_user_plan_tier(task.user_id) when 'free' then 0.2 when 'plus' then 1 when 'pro' then 15 else 0 end))$old$;
  new_limit text := 'kova_private.task_daily_limit(public.effective_user_plan_tier(task.user_id),%s)';
begin
  for change in select * from (values
    (mutate, $old$if p_action='acceptCopy' then$old$, $new$
      if p_action='create' and not kova_private.task_repeat_allowed(tier,coalesce(p_payload->>'repeat','none')) then
        raise exception 'task_frequency_not_allowed' using errcode='42501';
      end if;
      if p_action='acceptCopy' then$new$),
    (mutate, $old$if not found or p_expected_revision<>0 then raise exception 'task_copy_unavailable' using errcode='40001'; end if;$old$,
      $new$if not found or p_expected_revision<>0 then raise exception 'task_copy_unavailable' using errcode='40001'; end if;
      if not kova_private.task_repeat_allowed(tier,offered.repeat) then
        raise exception 'task_frequency_not_allowed' using errcode='42501';
      end if;$new$),
    (mutate, $old$if p_action='edit' then$old$, $new$
      if p_action in ('edit','resume','retry') and not kova_private.task_repeat_allowed(tier,
        case when p_action='edit' then coalesce(p_payload->>'repeat',task.repeat) else task.repeat end) then
        raise exception 'task_frequency_not_allowed' using errcode='42501';
      end if;
      if p_action='edit' then$new$),
    (mutate,'declare task public.scheduled_tasks%rowtype;',
      'declare removed_runs integer:=0; task public.scheduled_tasks%rowtype;'),
    (mutate,$old$elsif p_action='delete' then$old$, $new$elsif p_action='delete' then
      select count(*) into removed_runs from public.scheduled_task_runs r
       where r.task_id=task.id and r.user_id=p_user_id and r.started_at>=date_trunc('day',now(),'UTC');$new$),
    (mutate,'insert into public.scheduled_task_mutation_receipts(user_id,mutation_id,request_hash,result) values(p_user_id,p_mutation_id,fingerprint,result);',
      'insert into public.scheduled_task_mutation_receipts(user_id,mutation_id,request_hash,result,deleted_runs_today) values(p_user_id,p_mutation_id,fingerprint,result,removed_runs);'),
    (claim,old_count,new_count),
    (admission,old_count,new_count),
    (claim, plan_test, cadence_test),
    (admission, plan_test, cadence_test),
    (dispatch, plan_test, cadence_test),
    (claim, 'Task plan access must be renewed.', 'Choose a frequency supported by your current plan, then resume the task.'),
    (claim, format(old_limit,'daily_limit'), format(new_limit,'daily_limit')),
    (admission, format(old_limit,'max_runs_per_user_day'), format(new_limit,'max_runs_per_user_day'))
  ) as changes(routine,prior,replacement) loop
    body := pg_get_functiondef(change.routine);
    if length(body)-length(replace(body,change.prior,'')) <> length(change.prior) then
      raise exception 'task_interval_source_mismatch: %', change.routine;
    end if;
    execute replace(body,change.prior,change.replacement);
  end loop;
end
$upgrade$;

create index if not exists scheduled_task_runs_account_day on public.scheduled_task_runs(user_id, started_at);
