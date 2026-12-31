-- Forward migration. No jobs, credentials, runtime activation or existing schedules change.
alter table public.scheduled_tasks drop constraint scheduled_tasks_repeat_check,
 add constraint scheduled_tasks_repeat_check check (
   repeat in ('none','hourly','every_30_minutes','every_15_minutes','daily','weekly','monthly')
   or case when repeat ~ '^minutes_[1-9][0-9]{0,8}$' then substr(repeat,9)::integer >= 15 else false end
 );

-- A task keeps its original elapsed-time grid through DST, late completion and resume.
-- Do not replay missed intervals. Calendar schedules still follow local wall time.
create or replace function kova_private.next_task_occurrence(
  p_anchor timestamp,p_repeat text,p_zone text,p_after timestamptz
) returns timestamptz language plpgsql stable security invoker set search_path='' as $$
declare
  n integer; candidate timestamptz; local_after timestamp; step integer;
  stride interval := case when p_repeat='hourly' then interval '1 hour'
    when p_repeat='every_30_minutes' then interval '30 minutes' when p_repeat='every_15_minutes' then interval '15 minutes'
    when p_repeat ~ '^minutes_[1-9][0-9]{0,8}$' then make_interval(mins => substr(p_repeat,9)::integer) end;
begin
  if p_repeat='none' then return null; end if;
  if stride < interval '15 minutes' or p_anchor is null or p_after is null or p_repeat is null or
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

create or replace function kova_private.task_repeat_allowed(tier text, frequency text)
returns boolean language sql immutable security invoker set search_path='' as $$
  select coalesce(case
    when frequency in ('none','daily','weekly','monthly','hourly') then tier in ('free','plus','pro')
    when frequency='every_30_minutes' then tier in ('plus','pro')
    when frequency='every_15_minutes' then tier='pro'
    when frequency ~ '^minutes_[1-9][0-9]{0,8}$' then substr(frequency,9)::integer >=
      case tier when 'free' then 60 when 'plus' then 30 when 'pro' then 15 end
    else false end,false)
$$;
