begin;

-- A commercial workspace must retain its negotiated directory authorization.
-- Ordinary organizations continue using the original SSO/domain/owner rules.
create function kova_private.enterprise_scim_allowed(p_org uuid)
returns boolean language sql stable security invoker set search_path='' as $$
  select not exists (
    select 1 from public.enterprise_workspace_contracts where organization_id=p_org
  ) or exists (
    select 1 from public.enterprise_workspace_contracts
    where organization_id=p_org and state='active'
      and (valid_until is null or valid_until>now())
      and plan#>'{entitlements,features,sso}'='true'::jsonb
      and plan#>'{entitlements,features,workspaceAdministration}'='true'::jsonb
      and coalesce((plan#>'{entitlements,administration}') ? 'members',false)
  )
$$;

create or replace function kova_private.organization_scim_config_current(oid uuid)
returns boolean language sql stable security invoker set search_path='' as $$
  select kova_private.enterprise_scim_allowed(oid) and exists(
    select 1 from public.organization_scim_configs c
    join public.organizations o on o.id=c.organization_id
    join public.organization_members m on m.organization_id=o.id
      and m.user_id=c.issued_by and m.role='owner' and m.revoked_at is null
    join public.organization_sso_connections s on s.organization_id=o.id
      and s.provider_id=c.provider_id and s.state='configured'
    join public.organization_domains d on d.id=s.domain_id and d.organization_id=o.id
      and d.state='verified' and d.verification_expires_at>now()
    where c.organization_id=oid and c.enabled and c.expires_at>now()
      and o.state='active' and kova_private.organization_scim_actor_current(c.issued_by)
  )
$$;

create function kova_private.enforce_enterprise_scim_rotation()
returns trigger language plpgsql security invoker set search_path='' as $$
begin
  if not new.enabled then return new; end if;
  -- The configuration RPC holds the existing organization lock. Hold the
  -- contract row until commit so a concurrent amendment cannot race issuance.
  perform 1 from public.enterprise_workspace_contracts
    where organization_id=new.organization_id for share;
  if not kova_private.enterprise_scim_allowed(new.organization_id) then
    raise exception 'enterprise_scim_not_entitled' using errcode='42501';
  end if;
  return new;
end
$$;

create trigger enforce_enterprise_scim_rotation
before insert or update of token_hash,enabled on public.organization_scim_configs
for each row execute function kova_private.enforce_enterprise_scim_rotation();

create function kova_private.enforce_enterprise_agent_capacity()
returns trigger language plpgsql security invoker set search_path='' as $$
declare
  capacity numeric;
  settings jsonb;
begin
  if new.kind<>'agent' then return new; end if;
  if tg_op='UPDATE' and old.kind='agent' and old.organization_id=new.organization_id then
    return new;
  end if;
  -- Serializes concurrent admissions with the existing resource write RPC.
  perform 1 from public.organizations where id=new.organization_id for update;
  select plan#>'{entitlements,limits,workspaceAgents}' into settings
    from public.enterprise_workspace_contracts
    where organization_id=new.organization_id and state='active'
      and (valid_until is null or valid_until>now())
      and plan#>'{entitlements,features,workspaceAgents}'='true'::jsonb
    for share;
  if jsonb_typeof(settings)='number' then
    capacity := (settings#>>'{}')::numeric;
  end if;
  if coalesce(capacity,0)<1 or
    (select count(*) from public.enterprise_workspace_resources
      where organization_id=new.organization_id and kind='agent')>=capacity then
    raise exception 'enterprise_workspace_agent_limit' using errcode='54000';
  end if;
  return new;
end
$$;

create trigger enforce_enterprise_agent_capacity
before insert or update of organization_id,kind on public.enterprise_workspace_resources
for each row execute function kova_private.enforce_enterprise_agent_capacity();

revoke all on function kova_private.enterprise_scim_allowed(uuid),
  kova_private.enforce_enterprise_scim_rotation(),kova_private.enforce_enterprise_agent_capacity()
  from public,anon,authenticated;
grant execute on function kova_private.enterprise_scim_allowed(uuid),
  kova_private.enforce_enterprise_scim_rotation(),kova_private.enforce_enterprise_agent_capacity()
  to service_role;

commit;
