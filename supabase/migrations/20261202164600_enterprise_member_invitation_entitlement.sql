begin;

create function kova_private.enforce_enterprise_member_invitation()
returns trigger language plpgsql security invoker set search_path='' as $$
declare
  contract public.enterprise_workspace_contracts%rowtype;
begin
  -- Leave revocation available to owners and invite recipients after a plan change.
  if new.state = 'revoked' then return new; end if;
  if tg_op = 'UPDATE' and old.state = new.state and old.organization_id = new.organization_id then
    return new;
  end if;
  select * into contract from public.enterprise_workspace_contracts
    where organization_id=new.organization_id for share;
  if found and (
    contract.state is distinct from 'active'
    or (contract.valid_until is not null and contract.valid_until<=now())
    or contract.plan#>'{entitlements,features,memberInvitations}' is distinct from 'true'::jsonb
  ) then
    raise exception 'enterprise_member_invitations_not_entitled' using errcode='42501';
  end if;
  return new;
end
$$;

create trigger enforce_enterprise_member_invitation
before insert or update of state,organization_id on public.organization_invitations
for each row execute function kova_private.enforce_enterprise_member_invitation();

revoke all on function kova_private.enforce_enterprise_member_invitation()
  from public,anon,authenticated;
grant execute on function kova_private.enforce_enterprise_member_invitation() to service_role;

commit;
