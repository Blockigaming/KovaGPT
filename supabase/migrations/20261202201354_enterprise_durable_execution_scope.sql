begin;

-- Durable jobs keep the explicitly selected workspace. Copying a scheduled
-- task intentionally creates a personal, paused copy with no billing authority.
alter table public.scheduled_tasks add column organization_id uuid
  references public.organizations(id);

-- Organization content is returned only by the authenticated server's live
-- membership checks. Existing personal RLS remains unchanged and restrictive
-- guards prevent a removed member from reading old workspace content directly.
create policy scheduled_enterprise_server_read on public.scheduled_tasks as restrictive
  for select to authenticated using(organization_id is null);
create policy scheduled_enterprise_runs_server_read on public.scheduled_task_runs as restrictive
  for select to authenticated using(exists(select 1 from public.scheduled_tasks t where t.id=task_id and t.organization_id is null));
create policy scheduled_enterprise_events_server_read on public.scheduled_task_events as restrictive
  for select to authenticated using(exists(select 1 from public.scheduled_tasks t where t.id=task_id and t.organization_id is null));
create policy work_enterprise_server_read on public.work_execution_runs as restrictive
  for select to authenticated using(state#>>'{request,organizationId}' is null);
create policy work_enterprise_events_server_read on public.work_execution_events as restrictive
  for select to authenticated using(exists(select 1 from public.work_execution_runs r where r.id=run_id and r.state#>>'{request,organizationId}' is null));

create function kova_private.guard_scheduled_enterprise_scope()
returns trigger language plpgsql security invoker set search_path='' as $$
begin
  if tg_op='UPDATE' and new.organization_id is distinct from old.organization_id then
    raise exception 'task_enterprise_scope_immutable' using errcode='22023';
  end if;
  if new.organization_id is not null and new.status in ('scheduled','running') then
    perform public.read_enterprise_execution_scope(new.user_id,new.organization_id,'scheduledTasks');
  end if;
  return new;
end;
$$;
create trigger scheduled_enterprise_scope before insert or update of organization_id,status
  on public.scheduled_tasks for each row execute function kova_private.guard_scheduled_enterprise_scope();

-- Preserve the existing mutation, consent, revision, receipt, and account caps.
do $$
declare routine regprocedure:='public.mutate_scheduled_task(uuid,uuid,uuid,bigint,text,jsonb,text)'::regprocedure;
  definition text; original text;
begin
  select pg_get_functiondef(routine) into original;
  definition:=replace(original,
    'declare task public.scheduled_tasks%rowtype;',
    'declare task public.scheduled_tasks%rowtype;');
  definition:=replace(definition,
    'if p_mutation_id is null or p_task_id is null',
    'if p_payload ? ''organizationId'' and p_action<>''create'' then raise exception ''task_enterprise_scope_immutable'' using errcode=''22023''; end if;
 if p_mutation_id is null or p_task_id is null');
  definition:=replace(definition,
    'trigger_mode,timezone,schedule_local,context_refs,event_triggers,automation_consent_at)',
    'trigger_mode,timezone,schedule_local,context_refs,event_triggers,automation_consent_at,organization_id)');
  definition:=replace(definition,
    'mode,zone,local_anchor,refs,triggers,now()) returning * into task;',
    'mode,zone,local_anchor,refs,triggers,now(),(p_payload->>''organizationId'')::uuid) returning * into task;');
  if definition=original or position('organization_id)' in definition)=0
    or position('task_enterprise_scope_immutable' in definition)=0 then
    raise exception 'scheduled_enterprise_migration_drift';
  end if;
  execute definition;
end;
$$;

create function kova_private.guard_work_enterprise_scope()
returns trigger language plpgsql security invoker set search_path='' as $$
declare org uuid; scope jsonb;
begin
  org:=(new.state#>>'{request,organizationId}')::uuid;
  if tg_op='UPDATE' and (new.state->'enterpriseScope' is distinct from old.state->'enterpriseScope'
    or new.state#>'{request,organizationId}' is distinct from old.state#>'{request,organizationId}') then
    raise exception 'work_enterprise_scope_immutable' using errcode='22023';
  end if;
  if org is null then
    if new.state ? 'enterpriseScope' then raise exception 'work_enterprise_scope_invalid' using errcode='22023'; end if;
  elsif tg_op='INSERT' then
    scope:=public.read_enterprise_execution_scope(new.owner_id,org,'work');
    if new.state#>>'{enterpriseScope,organizationId}' is distinct from org::text
      or (new.state#>>'{enterpriseScope,revision}')::bigint is distinct from (scope->>'revision')::bigint then
      raise exception 'work_enterprise_scope_invalid' using errcode='42501';
    end if;
  end if;
  return new;
end;
$$;
create trigger work_enterprise_scope before insert or update of state on public.work_execution_runs
  for each row execute function kova_private.guard_work_enterprise_scope();

-- One provider cost, two independently defined contractual quantities, one
-- transaction. No personal token account is charged for workspace execution.
create function public.reserve_enterprise_composite_execution(
  p_actor uuid,p_org uuid,p_req uuid,p_feature_req uuid,p_revision bigint,p_feature text,p_units jsonb,
  p_model text,p_reasoning text,p_input integer,p_output integer,p_cost bigint
) returns void language plpgsql security invoker set search_path='' as $$
begin
  if p_req=p_feature_req then raise exception 'enterprise_request_identity_conflict' using errcode='22023'; end if;
  perform public.reserve_enterprise_inference(p_actor,p_org,p_req,p_revision,p_model,p_reasoning,p_input,p_output,p_cost);
  perform public.reserve_enterprise_execution(p_actor,p_org,p_feature_req,p_revision,p_feature,p_units,0);
end;
$$;

create function public.dispatch_enterprise_composite_execution(
  p_actor uuid,p_org uuid,p_req uuid,p_feature_req uuid,p_revision bigint
) returns boolean language plpgsql security invoker set search_path='' as $$
begin
  if not public.dispatch_enterprise_inference(p_actor,p_org,p_req)
    or not public.dispatch_enterprise_feature_usage(p_actor,p_org,p_feature_req,p_revision) then
    raise exception 'enterprise_execution_already_dispatched' using errcode='40001';
  end if;
  return true;
end;
$$;

create function public.finish_enterprise_composite_execution(
  p_actor uuid,p_org uuid,p_req uuid,p_feature_req uuid,p_input integer,p_output integer,p_cost bigint,p_units jsonb
) returns boolean language plpgsql security invoker set search_path='' as $$
declare inference_done boolean; feature_done boolean;
begin
  inference_done:=public.finish_enterprise_inference(p_actor,p_org,p_req,p_input,p_output,p_cost);
  feature_done:=public.finish_enterprise_feature_usage(p_actor,p_org,p_feature_req,p_units,
    case when p_units is null then null else 0 end);
  if inference_done is distinct from feature_done then
    raise exception 'enterprise_composite_receipt_mismatch' using errcode='40001';
  end if;
  return inference_done and feature_done;
end;
$$;

create function public.release_enterprise_composite_execution(p_actor uuid,p_org uuid,p_req uuid,p_feature_req uuid)
returns boolean language plpgsql security invoker set search_path='' as $$
declare inference public.enterprise_workspace_usage%rowtype; feature public.enterprise_workspace_usage%rowtype; zero_units jsonb;
begin
  select * into inference from public.enterprise_workspace_usage where organization_id=p_org and member_id=p_actor and request_id=p_req for update;
  if not found or inference.dispatched_at is not null or inference.model like 'enterprise-feature:%' then return false; end if;
  select * into feature from public.enterprise_workspace_usage where organization_id=p_org and member_id=p_actor and request_id=p_feature_req for update;
  if not found or feature.dispatched_at is not null or feature.model not like 'enterprise-feature:%' then return false; end if;
  select jsonb_object_agg(e.key,0) into zero_units from jsonb_each(feature.feature_units) e;
  return public.finish_enterprise_composite_execution(p_actor,p_org,p_req,p_feature_req,0,0,0,zero_units);
end;
$$;

create function public.reserve_enterprise_work_step(
  p_actor uuid,p_run uuid,p_step uuid,p_epoch bigint,p_model text,p_reasoning text,p_input integer,p_output integer,p_cost bigint
) returns void language plpgsql security invoker set search_path='' as $$
declare run public.work_execution_runs%rowtype; org uuid; scope jsonb; usage public.enterprise_workspace_usage%rowtype;
begin
  perform kova_private.lock_organization_accounts(array[p_actor]);
  select * into run from public.work_execution_runs where id=p_run and owner_id=p_actor for update;
  org:=(run.state#>>'{request,organizationId}')::uuid;
  if not found or org is null or run.status<>'running' or (run.state->>'epoch')::bigint<>p_epoch
    or run.state->>'model' is distinct from p_model or run.state->'step' is distinct from 'null'::jsonb
    or coalesce((run.state#>>'{lease,expiresAt}')::numeric,0)<=extract(epoch from clock_timestamp())*1000 then
    raise exception 'work_enterprise_binding_invalid' using errcode='42501';
  end if;
  scope:=public.read_enterprise_execution_scope(p_actor,org,'work');
  if (scope->>'revision')::bigint is distinct from (run.state#>>'{enterpriseScope,revision}')::bigint then
    raise exception 'enterprise_contract_changed' using errcode='40001';
  end if;
  perform public.reserve_enterprise_inference(p_actor,org,p_step,(scope->>'revision')::bigint,p_model,p_reasoning,p_input,p_output,p_cost);
  update public.enterprise_workspace_usage set execution_context=jsonb_build_object('workRunId',p_run,'stepId',p_step,'epoch',p_epoch)
    where organization_id=org and request_id=p_step;
  select * into usage from public.enterprise_workspace_usage where organization_id=org and request_id=p_run;
  if not found then
    perform public.reserve_enterprise_execution(p_actor,org,p_run,(scope->>'revision')::bigint,'work','{"workRuns":1}',0);
    update public.enterprise_workspace_usage set execution_context=jsonb_build_object('workRunId',p_run)
      where organization_id=org and request_id=p_run;
  elsif usage.member_id<>p_actor or usage.model<>'enterprise-feature:work' or usage.feature_units<>'{"workRuns":1}'::jsonb then
    raise exception 'work_enterprise_usage_conflict' using errcode='40001';
  end if;
end;
$$;

create function public.dispatch_enterprise_work_step(p_actor uuid,p_run uuid,p_step uuid,p_epoch bigint,p_input_hash text)
returns boolean language plpgsql security invoker set search_path='' as $$
declare run public.work_execution_runs%rowtype; org uuid; usage public.enterprise_workspace_usage%rowtype; scope jsonb;
begin
  perform kova_private.lock_organization_accounts(array[p_actor]);
  select * into run from public.work_execution_runs where id=p_run and owner_id=p_actor for update;
  org:=(run.state#>>'{request,organizationId}')::uuid;
  if not found or org is null or run.status<>'running' or (run.state->>'epoch')::bigint<>p_epoch
    or run.state#>>'{step,id}' is distinct from p_step::text
    or run.state#>>'{step,reservationId}' is distinct from p_step::text
    or run.state#>>'{step,inputHash}' is distinct from p_input_hash
    or coalesce((run.state#>>'{lease,expiresAt}')::numeric,0)<=extract(epoch from clock_timestamp())*1000 then
    raise exception 'work_enterprise_binding_invalid' using errcode='42501';
  end if;
  scope:=public.read_enterprise_execution_scope(p_actor,org,'work');
  if (scope->>'revision')::bigint is distinct from (run.state#>>'{enterpriseScope,revision}')::bigint
    or not public.dispatch_enterprise_inference(p_actor,org,p_step) then
    raise exception 'work_enterprise_dispatch_denied' using errcode='40001';
  end if;
  select * into usage from public.enterprise_workspace_usage where organization_id=org and request_id=p_run for update;
  if usage.dispatched_at is null and not public.dispatch_enterprise_feature_usage(p_actor,org,p_run,(scope->>'revision')::bigint) then
    raise exception 'work_enterprise_dispatch_denied' using errcode='40001';
  end if;
  return true;
end;
$$;

-- The primary run count is held across resumable steps. Release it only after
-- a terminal transition and durable zero-use proof for every linked reservation.
-- The run row serializes this check with admission/dispatch; taking an account
-- lock here would invert the order when invoked by the terminal-state trigger.
create function kova_private.release_undispatched_enterprise_work_run(p_actor uuid,p_run uuid)
returns boolean language plpgsql security invoker set search_path='' as $$
declare run public.work_execution_runs%rowtype; org uuid; usage public.enterprise_workspace_usage%rowtype;
begin
  select * into run from public.work_execution_runs where id=p_run and owner_id=p_actor for update;
  org:=(run.state#>>'{request,organizationId}')::uuid;
  if not found or org is null or run.status not in ('completed','failed','cancelled') then return false; end if;
  select * into usage from public.enterprise_workspace_usage
    where organization_id=org and member_id=p_actor and request_id=p_run for update;
  if not found or usage.model<>'enterprise-feature:work'
    or usage.execution_context->>'workRunId' is distinct from p_run::text
    or usage.dispatched_at is not null or usage.state='uncertain' then return false; end if;
  if not exists(select 1 from public.enterprise_workspace_usage u
      where u.organization_id=org and u.request_id<>p_run and u.execution_context->>'workRunId'=p_run::text)
    or exists(select 1 from public.enterprise_workspace_usage u
      where u.organization_id=org and u.request_id<>p_run and u.execution_context->>'workRunId'=p_run::text
        and (u.member_id<>p_actor or u.state<>'settled' or u.dispatched_at is not null
          or u.input_tokens<>0 or u.output_tokens<>0 or u.cost_micros<>0
          or exists(select 1 from jsonb_each_text(u.feature_units) e where e.value::numeric<>0))) then
    return false;
  end if;
  return public.release_enterprise_execution(p_actor,org,p_run);
end;
$$;

create function kova_private.release_terminal_enterprise_work_run()
returns trigger language plpgsql security invoker set search_path='' as $$
begin
  perform kova_private.release_undispatched_enterprise_work_run(new.owner_id,new.id);
  return new;
end;
$$;
create trigger work_enterprise_terminal_release after update of status,state on public.work_execution_runs
  for each row when (new.status in ('completed','failed','cancelled'))
  execute function kova_private.release_terminal_enterprise_work_run();

create function public.release_enterprise_work_step(p_actor uuid,p_run uuid,p_step uuid)
returns boolean language plpgsql security invoker set search_path='' as $$
declare org uuid; usage public.enterprise_workspace_usage%rowtype; finished boolean;
begin
  perform kova_private.lock_organization_accounts(array[p_actor]);
  select (state#>>'{request,organizationId}')::uuid into org from public.work_execution_runs where id=p_run and owner_id=p_actor for update;
  select * into usage from public.enterprise_workspace_usage where organization_id=org and member_id=p_actor and request_id=p_step for update;
  if not found or usage.execution_context->>'workRunId' is distinct from p_run::text or usage.dispatched_at is not null then return false; end if;
  finished:=public.finish_enterprise_inference(p_actor,org,p_step,0,0,0);
  if finished then perform kova_private.release_undispatched_enterprise_work_run(p_actor,p_run); end if;
  return finished;
end;
$$;

create function public.finish_enterprise_work_step(
  p_actor uuid,p_run uuid,p_step uuid,p_epoch bigint,p_input_hash text,p_receipt_hash text,p_input integer,p_output integer,p_cost bigint
) returns boolean language plpgsql security invoker set search_path='' as $$
declare run public.work_execution_runs%rowtype; usage public.enterprise_workspace_usage%rowtype; org uuid; finished boolean;
begin
  if p_input_hash is null or p_input_hash!~'^[a-f0-9]{64}$' or p_receipt_hash is null or p_receipt_hash!~'^[a-f0-9]{64}$' then
    raise exception 'work_enterprise_receipt_invalid' using errcode='22023';
  end if;
  perform kova_private.lock_organization_accounts(array[p_actor]);
  select * into run from public.work_execution_runs where id=p_run and owner_id=p_actor for update;
  org:=(run.state#>>'{request,organizationId}')::uuid;
  select * into usage from public.enterprise_workspace_usage where organization_id=org and member_id=p_actor and request_id=p_step for update;
  if not found or usage.execution_context->>'workRunId' is distinct from p_run::text
    or (usage.execution_context->>'epoch')::bigint is distinct from p_epoch then
    raise exception 'work_enterprise_binding_invalid' using errcode='42501';
  end if;
  if usage.execution_context ? 'receiptHash' then
    return usage.execution_context->>'receiptHash'=p_receipt_hash and usage.input_tokens=p_input and usage.output_tokens=p_output and usage.cost_micros=p_cost;
  end if;
  -- The persisted original step, not the current run epoch, authorizes a late
  -- authenticated receipt after cancellation, revocation, or contract expiry.
  if run.state#>>'{step,id}' is distinct from p_step::text
    or run.state#>>'{step,reservationId}' is distinct from p_step::text
    or (run.state#>>'{step,epoch}')::bigint is distinct from p_epoch
    or run.state#>>'{step,inputHash}' is distinct from p_input_hash then
    raise exception 'work_enterprise_binding_invalid' using errcode='42501';
  end if;
  finished:=public.finish_enterprise_inference(p_actor,org,p_step,p_input,p_output,p_cost);
  if finished then
    update public.enterprise_workspace_usage set execution_context=execution_context||jsonb_build_object('receiptHash',p_receipt_hash)
      where organization_id=org and request_id=p_step;
    perform public.finish_enterprise_feature_usage(p_actor,org,p_run,'{"workRuns":1}',0);
  end if;
  return finished;
end;
$$;

-- Execute grants remain service-only. No caller-supplied JWT can reserve or
-- settle another workspace's usage through the public API.
revoke all on function kova_private.guard_scheduled_enterprise_scope(),kova_private.guard_work_enterprise_scope(),
  kova_private.release_undispatched_enterprise_work_run(uuid,uuid),kova_private.release_terminal_enterprise_work_run() from public,anon,authenticated;
grant execute on function kova_private.release_undispatched_enterprise_work_run(uuid,uuid),kova_private.release_terminal_enterprise_work_run() to service_role;
revoke all on function public.reserve_enterprise_composite_execution(uuid,uuid,uuid,uuid,bigint,text,jsonb,text,text,integer,integer,bigint),
  public.release_enterprise_composite_execution(uuid,uuid,uuid,uuid),
  public.dispatch_enterprise_composite_execution(uuid,uuid,uuid,uuid,bigint),
  public.finish_enterprise_composite_execution(uuid,uuid,uuid,uuid,integer,integer,bigint,jsonb),
  public.reserve_enterprise_work_step(uuid,uuid,uuid,bigint,text,text,integer,integer,bigint),
  public.dispatch_enterprise_work_step(uuid,uuid,uuid,bigint,text),
  public.release_enterprise_work_step(uuid,uuid,uuid),
  public.finish_enterprise_work_step(uuid,uuid,uuid,bigint,text,text,integer,integer,bigint) from public,anon,authenticated;
grant execute on function public.reserve_enterprise_composite_execution(uuid,uuid,uuid,uuid,bigint,text,jsonb,text,text,integer,integer,bigint),
  public.release_enterprise_composite_execution(uuid,uuid,uuid,uuid),
  public.dispatch_enterprise_composite_execution(uuid,uuid,uuid,uuid,bigint),
  public.finish_enterprise_composite_execution(uuid,uuid,uuid,uuid,integer,integer,bigint,jsonb),
  public.reserve_enterprise_work_step(uuid,uuid,uuid,bigint,text,text,integer,integer,bigint),
  public.dispatch_enterprise_work_step(uuid,uuid,uuid,bigint,text),
  public.release_enterprise_work_step(uuid,uuid,uuid),
  public.finish_enterprise_work_step(uuid,uuid,uuid,bigint,text,text,integer,integer,bigint) to service_role;
commit;
