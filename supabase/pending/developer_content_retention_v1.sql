-- Configurable prospective content retention; never extend existing expiry or alter financial records.
alter table public.developer_account_owners add column content_retention_days integer not null default 30 check(content_retention_days between 1 and 30);
alter table public.developer_projects add column content_retention_days integer not null default 30 check(content_retention_days between 1 and 30);
create function public.enforce_developer_content_retention_v1() returns trigger language plpgsql security invoker set search_path='' as $$
declare days integer;
begin
  perform pg_advisory_xact_lock(hashtextextended('developer_billing',0));
  select least(o.content_retention_days,p.content_retention_days) into days from public.developer_projects p join public.developer_account_owners o on o.account_id=p.account_id where p.id=new.project_id and o.owner_id=new.owner_id;
  if not found then raise exception 'developer_owner_required' using errcode='42501'; end if;
  new.expires_at:=least(new.expires_at,new.created_at+make_interval(days=>days));
  return new;
end $$;
revoke all on function public.enforce_developer_content_retention_v1() from public,anon,authenticated;
grant execute on function public.enforce_developer_content_retention_v1() to service_role;
create trigger developer_content_retention_files_v1 before insert on public.developer_files for each row execute function public.enforce_developer_content_retention_v1();
create trigger developer_content_retention_conversations_v1 before insert on public.developer_conversations_v1 for each row execute function public.enforce_developer_content_retention_v1();
create trigger developer_content_retention_vectors_v1 before insert on public.developer_vector_stores_v1 for each row execute function public.enforce_developer_content_retention_v1();

-- Extend the existing owner-only settings RPC and redacted audit projection.
create or replace function public.manage_developer_security_v1(p_owner uuid,p_operation text,p_input jsonb) returns jsonb language plpgsql security invoker set search_path='' as $$
declare a uuid; p uuid; days integer; paused boolean; changed integer; page integer;
begin
  perform pg_advisory_xact_lock(hashtextextended(p_owner::text,20260903204500));
  if not kova_private.auth_user_exists(p_owner) or exists(select 1 from public.account_deletion_fences where user_id=p_owner) or exists(select 1 from public.banned_users where user_id=p_owner) or exists(select 1 from public.user_preferences where user_id=p_owner and coalesce((settings->>'lockdown_mode')::boolean,false)) then raise exception 'developer_owner_required' using errcode='42501'; end if;
  if jsonb_typeof(p_input) is distinct from 'object' or octet_length(p_input::text)>4096 then raise exception 'developer_input_invalid'; end if;
  perform pg_advisory_xact_lock(hashtextextended('developer_billing',0));
  a:=(p_input->>'accountId')::uuid; p:=(p_input->>'projectId')::uuid;
  if not exists(select 1 from public.developer_account_owners where account_id=a and owner_id=p_owner) or (p is not null and not exists(select 1 from public.developer_projects where account_id=a and id=p)) then raise exception 'developer_owner_required' using errcode='42501'; end if;
  if p_operation='get' then
    page:=coalesce((p_input->>'page')::integer,0);
    if page not between 0 and 1000 then raise exception 'developer_input_invalid'; end if;
    return jsonb_build_object('organization',(select jsonb_build_object('days',key_lifetime_days,'paused',key_issuance_paused,'retentionDays',content_retention_days) from public.developer_account_owners where account_id=a),
      'project',(select jsonb_build_object('days',key_lifetime_days,'paused',key_issuance_paused,'retentionDays',content_retention_days) from public.developer_projects where account_id=a and id=p),
      'events',coalesce((select jsonb_agg(to_jsonb(e) order by e.created_at desc,e.id desc) from (select id,event_type,created_at,result from public.account_audit_entries where user_id=p_owner and event_type in ('developer_organization_renamed','developer_members_invite','developer_members_set_role','developer_members_remove','developer_members_accept','developer_members_decline','developer_members_leave','developer_members_rename_member_project','developer_service_create_service','developer_service_revoke_service','developer_key_issue','developer_key_rotate','developer_key_revoke','developer_security_policy_changed','developer_workspace_archived','developer_workspace_restored','developer_content_retention_changed') order by created_at desc,id desc limit 26 offset page*25) e),'[]'::jsonb));
  end if;
  if p_operation='set_retention' then
    if jsonb_typeof(p_input->'days') is distinct from 'number' then raise exception 'developer_input_invalid'; end if;
    days:=(p_input->>'days')::integer;
    if days not between 1 and 30 then raise exception 'developer_input_invalid'; end if;
    if p is null then
      update public.developer_account_owners set content_retention_days=days where account_id=a and content_retention_days<>days;
    else
      update public.developer_projects set content_retention_days=days where account_id=a and id=p and content_retention_days<>days;
    end if;
    get diagnostics changed=row_count;
    if changed>0 then insert into public.account_audit_entries(user_id,event_type,safe_description,actor_id,target_id,result) values(p_owner,'developer_content_retention_changed','Developer content retention policy changed.',p_owner,coalesce(p,a)::text,'success'); end if;
    return jsonb_build_object('ok',true);
  end if;
  if p_operation<>'set_policy' or jsonb_typeof(p_input->'days') is distinct from 'number' or jsonb_typeof(p_input->'paused') is distinct from 'boolean' then raise exception 'developer_input_invalid'; end if;
  days:=(p_input->>'days')::integer; paused:=(p_input->>'paused')::boolean;
  if days not between 1 and 90 then raise exception 'developer_input_invalid'; end if;
  if p is null then
    update public.developer_account_owners set key_lifetime_days=days,key_issuance_paused=paused where account_id=a and (key_lifetime_days,key_issuance_paused) is distinct from (days,paused);
  else
    update public.developer_projects set key_lifetime_days=days,key_issuance_paused=paused where account_id=a and id=p and (key_lifetime_days,key_issuance_paused) is distinct from (days,paused);
  end if;
  get diagnostics changed=row_count;
  if changed>0 then insert into public.account_audit_entries(user_id,event_type,safe_description,actor_id,target_id,result) values(p_owner,'developer_security_policy_changed','Developer credential issuance policy changed.',p_owner,coalesce(p,a)::text,'success'); end if;
  return jsonb_build_object('ok',true);
end $$;
revoke all on function public.manage_developer_security_v1(uuid,text,jsonb) from public,anon,authenticated;
grant execute on function public.manage_developer_security_v1(uuid,text,jsonb) to service_role;
