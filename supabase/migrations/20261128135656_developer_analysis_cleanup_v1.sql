-- Recovery obligation for observed, trusted isolated-analysis provider IDs.
-- This intentionally survives account erasure and stores no user content or credentials.
create table public.developer_analysis_cleanup_v1 (
  container_id text primary key check(container_id ~ '^cntr_[A-Za-z0-9_-]{1,180}$'),
  credential_binding text not null check(credential_binding ~ '^[a-f0-9]{64}$'),
  observed_at timestamptz not null default clock_timestamp(),
  next_attempt_at timestamptz not null default clock_timestamp(),
  attempts integer not null default 0 check(attempts between 0 and 1000000),
  lease_token uuid,
  lease_expires_at timestamptz,
  check((lease_token is null)=(lease_expires_at is null))
);
create index developer_analysis_cleanup_due_v1_idx on public.developer_analysis_cleanup_v1(credential_binding,next_attempt_at,observed_at,container_id);
alter table public.developer_analysis_cleanup_v1 enable row level security;
revoke all on public.developer_analysis_cleanup_v1 from public,anon,authenticated;
grant select,insert,update,delete on public.developer_analysis_cleanup_v1 to service_role;

create function public.developer_analysis_cleanup_health_v1(p_binding text)
returns jsonb language sql stable security invoker set search_path='' as $$
  select jsonb_build_object('pending',count(*),'credential_mismatch',count(*) filter(where credential_binding<>p_binding),
    'overdue',count(*) filter(where observed_at<now()-interval '10 minutes'))
  from public.developer_analysis_cleanup_v1
$$;
revoke all on function public.developer_analysis_cleanup_health_v1(text) from public,anon,authenticated;
grant execute on function public.developer_analysis_cleanup_health_v1(text) to service_role;

create function public.enqueue_developer_analysis_cleanup_v1(p_container text,p_binding text)
returns boolean language plpgsql security invoker set search_path='' as $$
begin
  if coalesce(p_container,'') !~ '^cntr_[A-Za-z0-9_-]{1,180}$' or coalesce(p_binding,'') !~ '^[a-f0-9]{64}$'
    then raise exception 'developer_analysis_cleanup_invalid'; end if;
  insert into public.developer_analysis_cleanup_v1(container_id,credential_binding) values(p_container,p_binding) on conflict do nothing;
  return exists(select 1 from public.developer_analysis_cleanup_v1 where container_id=p_container and credential_binding=p_binding);
end $$;
revoke all on function public.enqueue_developer_analysis_cleanup_v1(text,text) from public,anon,authenticated;
grant execute on function public.enqueue_developer_analysis_cleanup_v1(text,text) to service_role;

create function public.claim_developer_analysis_cleanup_v1(p_binding text,p_container text default null)
returns jsonb language plpgsql security invoker set search_path='' as $$
declare c public.developer_analysis_cleanup_v1%rowtype;
begin
  if coalesce(p_binding,'') !~ '^[a-f0-9]{64}$' or (p_container is not null and p_container !~ '^cntr_[A-Za-z0-9_-]{1,180}$')
    then raise exception 'developer_analysis_cleanup_invalid'; end if;
  select * into c from public.developer_analysis_cleanup_v1 where credential_binding=p_binding
    and (p_container is null or container_id=p_container) and next_attempt_at<=clock_timestamp()
    and (lease_expires_at is null or lease_expires_at<=clock_timestamp())
    order by next_attempt_at,observed_at,container_id limit 1 for update skip locked;
  if not found then return null; end if;
  update public.developer_analysis_cleanup_v1 set lease_token=gen_random_uuid(),lease_expires_at=clock_timestamp()+interval '45 seconds',attempts=least(attempts+1,1000000)
    where container_id=c.container_id returning * into c;
  return jsonb_build_object('container_id',c.container_id,'lease_token',c.lease_token);
end $$;
revoke all on function public.claim_developer_analysis_cleanup_v1(text,text) from public,anon,authenticated;
grant execute on function public.claim_developer_analysis_cleanup_v1(text,text) to service_role;

create function public.finish_developer_analysis_cleanup_v1(p_binding text,p_container text,p_lease uuid,p_success boolean)
returns boolean language plpgsql security invoker set search_path='' as $$
declare c public.developer_analysis_cleanup_v1%rowtype;
begin
  if p_success is null then raise exception 'developer_analysis_cleanup_invalid'; end if;
  select * into c from public.developer_analysis_cleanup_v1 where credential_binding=p_binding and container_id=p_container
    and lease_token=p_lease and lease_expires_at>clock_timestamp() for update;
  if not found then return false; end if;
  if p_success then delete from public.developer_analysis_cleanup_v1 where container_id=c.container_id;
  else update public.developer_analysis_cleanup_v1 set lease_token=null,lease_expires_at=null,
    next_attempt_at=clock_timestamp()+make_interval(secs=>least(3600,15*(1<<least(attempts,8)))) where container_id=c.container_id;
  end if;
  return true;
end $$;
revoke all on function public.finish_developer_analysis_cleanup_v1(text,text,uuid,boolean) from public,anon,authenticated;
grant execute on function public.finish_developer_analysis_cleanup_v1(text,text,uuid,boolean) to service_role;
