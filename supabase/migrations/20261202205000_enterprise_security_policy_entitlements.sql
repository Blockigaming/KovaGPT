begin;

create function kova_private.enforce_enterprise_security_policy()
returns trigger language plpgsql security invoker set search_path='' as $$
declare
  v_organization_id uuid;
  contract public.enterprise_workspace_contracts%rowtype;
  features jsonb;
  entitled boolean;
begin
  if tg_table_name='organizations' then
    if new.retention_days_draft is null
      or old.retention_days_draft is not distinct from new.retention_days_draft then
      return new;
    end if;
    v_organization_id:=new.id;
  elsif tg_table_name='organization_domains' then
    -- Revocation and demotion to pending remain available for cleanup, including
    -- expiry cleanup of a previous verifier in the domain verification RPC.
    if tg_op='UPDATE' and old.organization_id=new.organization_id and old.domain=new.domain
      and (new.state='revoked' or (old.state='verified' and new.state='pending'
        and new.verified_at is null and new.verification_expires_at is null)) then
      return new;
    end if;
    v_organization_id:=new.organization_id;
  elsif tg_table_name='organization_sso_connections' then
    if new.state='disabled' then return new; end if;
    v_organization_id:=new.organization_id;
  else
    raise exception 'enterprise_security_policy_scope_invalid' using errcode='42501';
  end if;

  select * into contract from public.enterprise_workspace_contracts c
    where c.organization_id=v_organization_id for share;
  if not found then return new; end if;
  features:=contract.plan#>'{entitlements,features}';
  entitled:=case tg_table_name
    when 'organizations' then features->'securitySettings'='true'::jsonb
    when 'organization_domains' then
      features->'securitySettings'='true'::jsonb or features->'sso'='true'::jsonb
    else features->'sso'='true'::jsonb
  end;
  if contract.state is distinct from 'active'
    or (contract.valid_until is not null and contract.valid_until<=now())
    or entitled is not true then
    raise exception 'enterprise_security_policy_not_entitled' using errcode='42501';
  end if;
  return new;
end
$$;

create trigger enforce_enterprise_domain_entitlement
before insert or update of organization_id,domain,state,verified_at,verification_expires_at
on public.organization_domains for each row
execute function kova_private.enforce_enterprise_security_policy();

create trigger enforce_enterprise_sso_entitlement
before insert or update of organization_id,state,domain_id,provider_id
on public.organization_sso_connections for each row
execute function kova_private.enforce_enterprise_security_policy();

create trigger enforce_enterprise_retention_draft_entitlement
before update of retention_days_draft on public.organizations for each row
execute function kova_private.enforce_enterprise_security_policy();

revoke all on function kova_private.enforce_enterprise_security_policy()
  from public,anon,authenticated;
grant execute on function kova_private.enforce_enterprise_security_policy() to service_role;

commit;
