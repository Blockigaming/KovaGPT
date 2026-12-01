-- Register every observed bounded ID atomically before synchronous cleanup.
create function public.enqueue_developer_analysis_cleanup_batch_v2(p_containers text[],p_binding text)
returns boolean language plpgsql security invoker set search_path='' as $$
begin
  if coalesce(cardinality(p_containers),0) not between 1 and 256 or coalesce(p_binding,'') !~ '^[a-f0-9]{64}$'
    or exists(select 1 from unnest(p_containers) c(id) where coalesce(c.id,'') !~ '^cntr_[A-Za-z0-9_-]{1,180}$')
    or (select count(distinct id) from unnest(p_containers) c(id))<>cardinality(p_containers)
    then raise exception 'developer_analysis_cleanup_invalid'; end if;
  -- Persist all nonconflicting obligations even if one ID has another binding.
  -- A false receipt prevents synchronous deletion; never overwrite a binding.
  insert into public.developer_analysis_cleanup_v1(container_id,credential_binding)
    select id,p_binding from unnest(p_containers) c(id) order by id on conflict do nothing;
  return (select count(*) from public.developer_analysis_cleanup_v1 where container_id=any(p_containers) and credential_binding=p_binding)=cardinality(p_containers);
end $$;
revoke all on function public.enqueue_developer_analysis_cleanup_batch_v2(text[],text) from public,anon,authenticated;
grant execute on function public.enqueue_developer_analysis_cleanup_batch_v2(text[],text) to service_role;
