begin;

create table public.enterprise_workspace_usage (
  organization_id uuid not null references public.enterprise_workspace_contracts(organization_id) on delete restrict,
  request_id uuid not null,
  member_id uuid not null,
  period_start timestamptz not null,
  model text not null,
  reasoning text not null,
  state text not null default 'reserved' check (state in ('reserved','settled','uncertain')),
  input_tokens integer not null check (input_tokens between 0 and 250000),
  output_tokens integer not null check (output_tokens between 0 and 16384),
  cost_micros bigint not null check (cost_micros between 0 and 100000000),
  created_at timestamptz not null default transaction_timestamp(),
  finished_at timestamptz,
  primary key (organization_id, request_id)
);
create index enterprise_workspace_usage_period
  on public.enterprise_workspace_usage(organization_id, created_at, member_id, model);
alter table public.enterprise_workspace_usage enable row level security;
revoke all on public.enterprise_workspace_usage from public, anon, authenticated;
grant select, insert, update on public.enterprise_workspace_usage to service_role;

create function kova_private.enterprise_usage_period(p_reset text, p_started timestamptz)
returns timestamptz language sql stable set search_path='' as $$
  select greatest(p_started, case p_reset
    when 'monthly' then date_trunc('month', transaction_timestamp(), 'UTC')
    when 'annual' then date_trunc('year', transaction_timestamp(), 'UTC')
    else p_started end);
$$;
revoke all on function kova_private.enterprise_usage_period(text,timestamptz) from public, anon, authenticated;
grant execute on function kova_private.enterprise_usage_period(text,timestamptz) to service_role;

create function public.read_enterprise_inference_context(p_actor uuid, p_org uuid, p_resources uuid[])
returns jsonb language plpgsql security invoker set search_path='' as $$
declare
  v_contract public.enterprise_workspace_contracts%rowtype;
  v_resources jsonb;
begin
  if not kova_private.auth_account_available(p_actor,true)
    or not exists(select 1 from public.organization_members m
      where m.organization_id=p_org and m.user_id=p_actor and m.revoked_at is null) then
    raise exception 'enterprise_workspace_forbidden' using errcode='42501';
  end if;
  select c.* into v_contract from public.enterprise_workspace_contracts c
    join public.organizations o on o.id=c.organization_id and o.state='active'
    where c.organization_id=p_org and c.state='active' and (c.valid_until is null or c.valid_until>now());
  if not found then raise exception 'enterprise_workspace_forbidden' using errcode='42501'; end if;
  if p_resources is null or cardinality(p_resources)>3 then
    raise exception 'enterprise_context_invalid' using errcode='22023';
  end if;
  select coalesce(jsonb_agg(jsonb_build_object('kind',r.kind,'title',r.title,'content',r.content)
    order by array_position(p_resources,r.id)),'[]'::jsonb) into v_resources
  from public.enterprise_workspace_resources r where r.organization_id=p_org and r.id=any(p_resources)
    and (v_contract.plan#>'{entitlements,features}')->(case r.kind
      when 'knowledge' then 'companyKnowledge' when 'agent' then 'workspaceAgents'
      else 'sharedResources' end)='true'::jsonb;
  if jsonb_array_length(v_resources)<>cardinality(p_resources) then
    raise exception 'enterprise_resource_forbidden' using errcode='42501';
  end if;
  return jsonb_build_object('revision',v_contract.revision,'resources',v_resources);
end;
$$;

create function public.reserve_enterprise_inference(
  p_actor uuid,p_org uuid,p_req uuid,p_revision bigint,p_model text,p_reasoning text,
  p_input integer,p_output integer,p_cost bigint
) returns void language plpgsql security invoker set search_path='' as $$
declare
  v_contract public.enterprise_workspace_contracts%rowtype;
  v_entitlements jsonb;
  v_period timestamptz;
  v_org_credits bigint;
  v_org_cost bigint;
  v_member_requests bigint;
  v_member_credits bigint;
  v_model_requests bigint;
begin
  if p_req is null or p_input is null or p_output is null or p_cost is null or p_revision is null
    or p_input not between 1 and 250000 or p_output not between 1 and 16384
    or p_cost not between 1 and 100000000 then
    raise exception 'enterprise_reservation_invalid' using errcode='22023';
  end if;
  -- Match the workspace lock order. Revocation and suspension wait on admission
  -- without allowing the request to race past the membership check.
  perform kova_private.lock_organization_accounts(array[p_actor]);
  perform 1 from public.organizations o where o.id=p_org and o.state='active' for share;
  if not found then raise exception 'enterprise_workspace_forbidden' using errcode='42501'; end if;
  select c.* into v_contract from public.enterprise_workspace_contracts c
    where c.organization_id=p_org and c.state='active' and (c.valid_until is null or c.valid_until>now()) for update;
  if not found or not kova_private.auth_account_available(p_actor,true)
    or not exists(select 1 from public.organization_members m
      where m.organization_id=p_org and m.user_id=p_actor and m.revoked_at is null) then
    raise exception 'enterprise_workspace_forbidden' using errcode='42501';
  end if;
  if p_revision<>v_contract.revision then
    raise exception 'enterprise_contract_changed' using errcode='40001';
  end if;
  v_entitlements:=v_contract.plan->'entitlements';
  if p_model is null or p_reasoning is null
    or jsonb_typeof(v_entitlements->'models'->p_model) is distinct from 'number'
    or coalesce((v_entitlements->'reasoning') ? p_reasoning,false) is false then
    raise exception 'enterprise_model_not_entitled' using errcode='42501';
  end if;
  if exists(select 1 from public.enterprise_workspace_usage u
    where u.organization_id=p_org and u.request_id=p_req) then
    raise exception 'enterprise_request_already_admitted' using errcode='23505';
  end if;
  v_period:=kova_private.enterprise_usage_period(v_entitlements->>'creditReset',v_contract.started_at);
  select coalesce(sum(u.input_tokens+u.output_tokens),0),coalesce(sum(u.cost_micros),0),
    count(*) filter (where u.member_id=p_actor),
    coalesce(sum(u.input_tokens+u.output_tokens) filter (where u.member_id=p_actor),0),
    count(*) filter (where u.model=p_model)
  into v_org_credits,v_org_cost,v_member_requests,v_member_credits,v_model_requests
  from public.enterprise_workspace_usage u where u.organization_id=p_org and u.created_at>=v_period;
  if v_org_credits+p_input+p_output>coalesce((v_entitlements->>'workspaceCredits')::bigint,0)
    or v_org_cost+p_cost>coalesce((v_entitlements->>'spendCapCents')::bigint,0)*10000
    or v_model_requests>=coalesce((v_entitlements->'models'->>p_model)::bigint,0)
    or v_member_requests>=coalesce((v_entitlements->>'memberRequestLimit')::bigint,1000000000000)
    or v_member_credits+p_input+p_output>coalesce((v_entitlements->>'memberTokenLimit')::bigint,1000000000000) then
    raise exception 'enterprise_allowance_exhausted' using errcode='54000';
  end if;
  insert into public.enterprise_workspace_usage
    (organization_id,request_id,member_id,period_start,model,reasoning,input_tokens,output_tokens,cost_micros)
    values (p_org,p_req,p_actor,v_period,p_model,p_reasoning,p_input,p_output,p_cost);
end;
$$;

create function public.finish_enterprise_inference(
  p_actor uuid,p_org uuid,p_req uuid,p_input integer,p_output integer,p_cost bigint
) returns boolean language plpgsql security invoker set search_path='' as $$
declare v_verified boolean;
begin
  select p_input between 0 and u.input_tokens and p_output between 0 and u.output_tokens
    and p_cost between 0 and u.cost_micros into v_verified
  from public.enterprise_workspace_usage u where u.organization_id=p_org and u.member_id=p_actor
    and u.request_id=p_req and u.state='reserved' for update;
  if not found then return false; end if;
  update public.enterprise_workspace_usage set
    state=case when v_verified then 'settled' else 'uncertain' end,
    input_tokens=case when v_verified then p_input else input_tokens end,
    output_tokens=case when v_verified then p_output else output_tokens end,
    cost_micros=case when v_verified then p_cost else cost_micros end,
    finished_at=transaction_timestamp()
  where organization_id=p_org and member_id=p_actor and request_id=p_req;
  return coalesce(v_verified,false);
end;
$$;

create function public.read_enterprise_inference_usage(p_actor uuid,p_org uuid,p_after uuid default null)
returns jsonb language plpgsql security invoker set search_path='' as $$
declare
  v_contract public.enterprise_workspace_contracts%rowtype;
  v_role text;
  v_period timestamptz;
  v_members jsonb;
  v_totals jsonb;
  v_admin boolean;
  v_next_cursor uuid;
begin
  select c.* into v_contract from public.enterprise_workspace_contracts c
    join public.organizations o on o.id=c.organization_id and o.state='active'
    where c.organization_id=p_org and c.state='active' and (c.valid_until is null or c.valid_until>now());
  select m.role into v_role from public.organization_members m
    where m.organization_id=p_org and m.user_id=p_actor and m.revoked_at is null;
  if v_contract.organization_id is null or v_role is null
    or not kova_private.auth_account_available(p_actor,true)
    or v_contract.plan#>'{entitlements,features,usageAnalytics}' is distinct from 'true'::jsonb then
    raise exception 'enterprise_usage_forbidden' using errcode='42501';
  end if;
  v_admin:=v_role='owner' or (v_role='admin' and
    coalesce((v_contract.plan#>'{entitlements,administration}') ? 'usage',false));
  v_period:=kova_private.enterprise_usage_period(v_contract.plan#>>'{entitlements,creditReset}',v_contract.started_at);
  select jsonb_build_object('requests',count(*),'inputTokens',coalesce(sum(input_tokens),0),
    'outputTokens',coalesce(sum(output_tokens),0),'workspaceCredits',coalesce(sum(input_tokens+output_tokens),0),
    'costMicros',coalesce(sum(cost_micros),0),'unreconciledRequests',count(*) filter(where state<>'settled'))
    into v_totals from public.enterprise_workspace_usage
    where organization_id=p_org and created_at>=v_period and (v_admin or member_id=p_actor);
  if v_admin then
    select coalesce(jsonb_agg(x order by x."memberId"),'[]'::jsonb) into v_members from (
      select member_id as "memberId",count(*) as requests,sum(input_tokens) as "inputTokens",
        sum(output_tokens) as "outputTokens",sum(input_tokens+output_tokens) as "workspaceCredits",
        sum(cost_micros) as "costMicros",count(*) filter(where state<>'settled') as "unreconciledRequests"
      from public.enterprise_workspace_usage where organization_id=p_org and created_at>=v_period
        and (p_after is null or member_id>p_after)
      group by member_id order by member_id limit 101
    ) x;
    if jsonb_array_length(v_members)=101 then
      v_members:=v_members-100;
      v_next_cursor:=(v_members->99->>'memberId')::uuid;
    end if;
  end if;
  return jsonb_build_object('periodStart',v_period,'totals',v_totals,'scope',case when v_admin then 'organization' else 'member' end)
    || case when v_admin then jsonb_build_object('members',v_members,'nextMemberCursor',v_next_cursor) else '{}'::jsonb end;
end;
$$;

revoke all on function public.read_enterprise_inference_context(uuid,uuid,uuid[]),
  public.reserve_enterprise_inference(uuid,uuid,uuid,bigint,text,text,integer,integer,bigint),
  public.finish_enterprise_inference(uuid,uuid,uuid,integer,integer,bigint),
  public.read_enterprise_inference_usage(uuid,uuid,uuid) from public, anon, authenticated;
grant execute on function public.read_enterprise_inference_context(uuid,uuid,uuid[]),
  public.reserve_enterprise_inference(uuid,uuid,uuid,bigint,text,text,integer,integer,bigint),
  public.finish_enterprise_inference(uuid,uuid,uuid,integer,integer,bigint),
  public.read_enterprise_inference_usage(uuid,uuid,uuid) to service_role;

commit;
