-- Future credential issuance policy. Existing keys are not silently revoked.
alter table public.developer_account_owners add column key_lifetime_days integer not null default 90 check(key_lifetime_days between 1 and 90), add column key_issuance_paused boolean not null default false;
alter table public.developer_projects add column key_lifetime_days integer not null default 90 check(key_lifetime_days between 1 and 90), add column key_issuance_paused boolean not null default false;
create function public.enforce_developer_key_policy_v1() returns trigger language plpgsql security invoker set search_path='' as $$
declare days integer; paused boolean;
begin
  if not new.enabled or new.revoked_at is not null then return new; end if;
  if tg_op='UPDATE' then
    if old.enabled and old.revoked_at is null and old.account_id=new.account_id and old.project_id=new.project_id and old.expires_at>=new.expires_at then return new; end if;
  end if;
  -- Same lock as policy mutations and credential issuance, including rotation.
  perform pg_advisory_xact_lock(hashtextextended('developer_billing',0));
  select least(o.key_lifetime_days,p.key_lifetime_days),o.key_issuance_paused or p.key_issuance_paused into days,paused
    from public.developer_account_owners o join public.developer_projects p on p.account_id=o.account_id where o.account_id=new.account_id and p.id=new.project_id;
  if not found or paused or new.expires_at>clock_timestamp()+make_interval(days=>days) then raise exception 'developer_key_policy_denied' using errcode='42501'; end if;
  return new;
end $$;
revoke all on function public.enforce_developer_key_policy_v1() from public,anon,authenticated;
grant execute on function public.enforce_developer_key_policy_v1() to service_role;
create trigger developer_key_policy_v1 before insert or update of enabled,revoked_at,account_id,project_id,expires_at on public.developer_billing_keys for each row execute function public.enforce_developer_key_policy_v1();

create function public.manage_developer_security_v1(p_owner uuid,p_operation text,p_input jsonb) returns jsonb language plpgsql security invoker set search_path='' as $$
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
    return jsonb_build_object('organization',(select jsonb_build_object('days',key_lifetime_days,'paused',key_issuance_paused) from public.developer_account_owners where account_id=a),
      'project',(select jsonb_build_object('days',key_lifetime_days,'paused',key_issuance_paused) from public.developer_projects where account_id=a and id=p),
      'events',coalesce((select jsonb_agg(to_jsonb(e) order by e.created_at desc,e.id desc) from (select id,event_type,created_at,result from public.account_audit_entries where user_id=p_owner and event_type in ('developer_organization_renamed','developer_members_invite','developer_members_set_role','developer_members_remove','developer_members_accept','developer_members_decline','developer_members_leave','developer_members_rename_member_project','developer_service_create_service','developer_service_revoke_service','developer_key_issue','developer_key_rotate','developer_key_revoke','developer_security_policy_changed') order by created_at desc,id desc limit 26 offset page*25) e),'[]'::jsonb));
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
