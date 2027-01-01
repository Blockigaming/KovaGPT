-- Native iOS third-party AI consent. Only a verified owner-bound API can
-- record the explicit current-version decision through the service role.
create table public.kova_native_ai_consent (
  user_id uuid primary key references auth.users(id) on delete cascade,
  consent_version text not null check (length(consent_version) between 1 and 64),
  accepted boolean not null,
  decided_at timestamptz,
  check (not accepted or decided_at is not null)
);
alter table public.kova_native_ai_consent enable row level security;
revoke all on public.kova_native_ai_consent from public, anon, authenticated, service_role;
grant select,insert,update on public.kova_native_ai_consent to service_role;

-- First verified native access reserves a pending, non-consenting record
-- before the app workspace can mount. This also pauses owned background jobs
-- until the user explicitly decides; other existing web-only accounts remain
-- unchanged. Repeated reads never overwrite a decision.
create function public.kova_native_ai_consent_state(p_user uuid)
returns jsonb language plpgsql security invoker set search_path='' as $$
begin
  if p_user is null then raise exception 'native_ai_consent_invalid'; end if;
  insert into public.kova_native_ai_consent(user_id,consent_version,accepted)
    values(p_user,'2026-12-16.1',false) on conflict(user_id) do nothing;
  return (select jsonb_build_object('version',consent_version,'accepted',accepted,'decided',decided_at is not null)
    from public.kova_native_ai_consent where user_id=p_user);
end;
$$;
create function public.kova_native_ai_consent_decide(p_user uuid,p_version text,p_accepted boolean)
returns jsonb language plpgsql security invoker set search_path='' as $$
begin
  if p_user is null or p_version is distinct from '2026-12-16.1' or p_accepted is null
    then raise exception 'native_ai_consent_invalid' using errcode='22023'; end if;
  insert into public.kova_native_ai_consent(user_id,consent_version,accepted,decided_at)
    values(p_user,p_version,p_accepted,clock_timestamp())
    on conflict(user_id) do update set consent_version=excluded.consent_version,
      accepted=excluded.accepted,decided_at=clock_timestamp();
  return public.kova_native_ai_consent_state(p_user);
end;
$$;
revoke all on function public.kova_native_ai_consent_state(uuid),public.kova_native_ai_consent_decide(uuid,text,boolean)
  from public,anon,authenticated;
grant execute on function public.kova_native_ai_consent_state(uuid),public.kova_native_ai_consent_decide(uuid,text,boolean) to service_role;

-- Background work already authorized on the web remains unchanged for accounts
-- without a native decision. A recorded revocation blocks future provider
-- submissions from the account's scheduled tasks, summaries and index jobs.
create function public.kova_native_ai_background_allowed(p_kind text,p_job uuid)
returns boolean language plpgsql stable security invoker set search_path='' as $$
declare owner uuid; decision public.kova_native_ai_consent%rowtype;
begin
  case p_kind
    when 'scheduled_task' then select user_id into owner from public.scheduled_tasks where id=p_job;
    when 'chat_summary' then select user_id into owner from public.chat_context_summaries where id=p_job;
    when 'workspace_index' then select owner_id into owner from public.workspace_search_index where id=p_job;
    else return false;
  end case;
  if owner is null then return false; end if;
  select * into decision from public.kova_native_ai_consent where user_id=owner;
  if not found then return true; end if;
  return decision.consent_version='2026-12-16.1' and decision.accepted;
end;
$$;
revoke all on function public.kova_native_ai_background_allowed(text,uuid) from public,anon,authenticated;
grant execute on function public.kova_native_ai_background_allowed(text,uuid) to service_role;
