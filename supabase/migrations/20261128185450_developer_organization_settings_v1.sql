-- Owner-only organization display-name settings. No billing or identity changes.
create function public.rename_developer_organization_v1(p_owner uuid,p_account uuid,p_name text)
returns jsonb language plpgsql security invoker set search_path='' as $$
declare old_name text; normalized text:=btrim(p_name);
begin
  perform pg_advisory_xact_lock(hashtextextended(p_owner::text,20260903204500));
  if not kova_private.auth_user_exists(p_owner) or exists(select 1 from public.account_deletion_fences where user_id=p_owner)
    or exists(select 1 from public.banned_users where user_id=p_owner)
    or exists(select 1 from public.user_preferences where user_id=p_owner and coalesce((settings->>'lockdown_mode')::boolean,false))
    then raise exception 'developer_owner_required' using errcode='42501'; end if;
  perform pg_advisory_xact_lock(hashtextextended('developer_billing',0));
  if normalized is null or length(normalized) not between 1 and 80 or normalized ~ '[[:cntrl:]]' then raise exception 'developer_input_invalid'; end if;
  select name into old_name from public.developer_account_owners where account_id=p_account and owner_id=p_owner for update;
  if not found then raise exception 'developer_owner_required' using errcode='42501'; end if;
  if old_name is distinct from normalized then
    update public.developer_account_owners set name=normalized where account_id=p_account and owner_id=p_owner;
    insert into public.account_audit_entries(user_id,event_type,safe_description,actor_id,target_id,result)
      values(p_owner,'developer_organization_renamed','Developer organization display name changed.',p_owner,p_account::text,'success');
  end if;
  return jsonb_build_object('accountId',p_account,'name',normalized);
end $$;
revoke all on function public.rename_developer_organization_v1(uuid,uuid,text) from public,anon,authenticated;
grant execute on function public.rename_developer_organization_v1(uuid,uuid,text) to service_role;
