begin;

-- Enterprise memberships use the negotiated seat trigger on organization_members.
-- Preserve the default organizational cap and per-account safeguards elsewhere.
do $migration$
declare
  definition text;
  target text;
begin
  definition:=pg_get_functiondef('public.mutate_organization(uuid,uuid,uuid,bigint,text,jsonb,text)'::regprocedure);
  target:='if (select count(*) from public.organization_members where organization_id=p_organization_id and revoked_at is null)>=100 then';
  if position(target in definition)=0 then
    raise exception 'enterprise_invitation_seat_capacity_definition_changed';
  end if;
  execute replace(definition,target,
    'if not exists(select 1 from public.enterprise_workspace_contracts where organization_id=p_organization_id) and (select count(*) from public.organization_members where organization_id=p_organization_id and revoked_at is null)>=100 then');

  definition:=pg_get_functiondef('kova_private.organization_scim_apply_membership(uuid)'::regprocedure);
  target:='(SELECT count(*) FROM public.organization_members WHERE organization_id=row.organization_id AND revoked_at IS NULL)>=100';
  if position(target in definition)=0 then
    raise exception 'enterprise_scim_seat_capacity_definition_changed';
  end if;
  execute replace(definition,target,
    '(not exists(select 1 from public.enterprise_workspace_contracts where organization_id=row.organization_id) and (SELECT count(*) FROM public.organization_members WHERE organization_id=row.organization_id AND revoked_at IS NULL)>=100)');

  definition:=pg_get_functiondef('public.organization_scim_rpc(uuid,text,text,jsonb)'::regprocedure);
  target:='(SELECT count(*) FROM public.organization_scim_users WHERE organization_id=p_org)>=1000';
  if position(target in definition)=0 then
    raise exception 'enterprise_scim_directory_capacity_definition_changed';
  end if;
  execute replace(definition,target,
    '(SELECT count(*) FROM public.organization_scim_users WHERE organization_id=p_org)>=(case when exists(select 1 from public.enterprise_workspace_contracts where organization_id=p_org) then 100000 else 1000 end)');
end
$migration$;

commit;
