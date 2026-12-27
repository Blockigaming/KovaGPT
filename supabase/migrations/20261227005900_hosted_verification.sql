-- Optional application verification for an existing Supabase Auth session.
-- No tokens, passwords, native factors or authentication levels are issued here.
create schema kova_hosted_guard;
revoke all on schema kova_hosted_guard from public, anon, authenticated, service_role;

create table kova_hosted_guard.enrollments (
  user_id uuid primary key references auth.users(id) on delete cascade,
  phone_binding bytea
);

create table kova_hosted_guard.approvals (
  user_id uuid not null references kova_hosted_guard.enrollments on delete cascade,
  session_id uuid not null,
  approved_at timestamptz not null,
  method text not null check (method in ('enable', 'device', 'sms', 'recover')),
  device_id uuid unique,
  primary key (user_id, session_id),
  check (method <> 'recover' or device_id is null)
);

create table kova_hosted_guard.codes (
  user_id uuid not null references kova_hosted_guard.enrollments on delete cascade,
  digest text not null check (digest ~ '^[0-9a-f]{64}$'),
  primary key (user_id, digest)
);

create table kova_hosted_guard.challenges (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references kova_hosted_guard.enrollments on delete cascade,
  session_id uuid not null,
  kind text not null check (kind in ('device', 'sms')),
  digest text not null check (digest ~ '^[0-9a-f]{64}$'),
  expires_at timestamptz not null,
  attempts integer not null default 0,
  queued boolean not null default false,
  approver uuid references kova_hosted_guard.approvals(device_id) on delete cascade,
  unique (user_id, session_id, kind)
);
create index hosted_challenge_approver on kova_hosted_guard.challenges(approver);

-- Rolling limits span sessions and replacement challenges. Failed guesses commit.
create table kova_hosted_guard.attempts (
  user_id uuid not null references kova_hosted_guard.enrollments on delete cascade,
  action text not null,
  attempted_at timestamptz not null
);
create index hosted_action_window on kova_hosted_guard.attempts(user_id, action, attempted_at);
alter table kova_hosted_guard.enrollments enable row level security;
alter table kova_hosted_guard.approvals enable row level security;
alter table kova_hosted_guard.codes enable row level security;
alter table kova_hosted_guard.challenges enable row level security;
alter table kova_hosted_guard.attempts enable row level security;
revoke all on all tables in schema kova_hosted_guard from public, anon, authenticated, service_role;

-- Use only the live provider records. A pending change, different number or
-- different confirmation invalidates the frozen SMS destination and SMS grants.
create function kova_hosted_guard.live_sessions(p_user uuid)
returns table (
  session_id uuid, fresh boolean, sms_allowed boolean, phone text, binding bytea,
  approved_at timestamptz, method text, device_id uuid, native_mfa boolean
)
language sql stable security invoker set search_path = '' as $$
  with identity as (
    select u.id, case when u.phone_confirmed_at <= statement_timestamp()
      and coalesce(u.phone_change, '') = '' and u.phone ~ '^[+]?[1-9][0-9]{7,14}$'
      then '+' || ltrim(u.phone, '+') end as phone,
      u.phone_confirmed_at,
      exists(select 1 from auth.mfa_factors f where f.user_id = u.id and f.status = 'verified') as native_mfa
    from auth.users u where u.id = p_user and not u.is_anonymous and u.deleted_at is null
      and u.email_confirmed_at is not null and (u.banned_until is null or u.banned_until <= statement_timestamp())
  ), verified as (
    select i.*, sha256(convert_to(i.id::text || ':' || i.phone || ':' ||
      extract(epoch from i.phone_confirmed_at)::text, 'UTF8')) as binding
    from identity i
  )
  select s.id, coalesce(amr.fresh, false), eligible.sms, u.phone, u.binding,
    a.approved_at, a.method, a.device_id, u.native_mfa
  from verified u join auth.sessions s on s.user_id = u.id
  left join kova_hosted_guard.enrollments e on e.user_id = u.id
  cross join lateral (
    select bool_or(c.authentication_method in
      ('password', 'oauth', 'totp', 'mfa/totp', 'webauthn', 'mfa/webauthn', 'passkey')
      and c.updated_at between statement_timestamp() - interval '10 minutes' and statement_timestamp()) as fresh,
      -- Supabase's generic otp AMR can itself be a phone login. Fail closed.
      bool_and(coalesce(c.authentication_method in
        ('password', 'oauth', 'totp', 'mfa/totp', 'webauthn', 'mfa/webauthn', 'passkey', 'sso/saml', 'magiclink'), false)) as independent
    from auth.mfa_amr_claims c where c.session_id = s.id
  ) amr
  cross join lateral (select coalesce(e.phone_binding = u.binding and amr.independent, false) as sms) eligible
  left join kova_hosted_guard.approvals a on a.user_id = u.id and a.session_id = s.id
    and (a.method <> 'sms' or eligible.sms)
  where (s.not_after is null or s.not_after > statement_timestamp())
    and (not u.native_mfa or s.aal = 'aal2')
$$;
revoke all on function kova_hosted_guard.live_sessions(uuid) from public, anon, authenticated, service_role;

-- The only browser-executable predicate has no arbitrary account selector.
create function kova_auth_guard.hosted_session_verified() returns boolean
language plpgsql stable security definer set search_path = '' as $$
declare
  claims jsonb := nullif(current_setting('request.jwt.claims', true), '')::jsonb;
  uid uuid;
begin
  if claims->>'role' is distinct from 'authenticated' or claims->>'sub' is null then return false; end if;
  uid := (claims->>'sub')::uuid;
  if not exists (select 1 from kova_hosted_guard.enrollments e where e.user_id = uid) then
    return true;
  end if;
  return not (claims ? 'kova_auth') and exists (
    select 1 from kova_hosted_guard.live_sessions(uid) s
    where s.session_id = (claims->>'session_id')::uuid and s.approved_at is not null
      and (not s.native_mfa or claims->>'aal' = 'aal2')
  );
exception when invalid_text_representation then
  return false;
end
$$;
revoke all on function kova_auth_guard.hosted_session_verified() from public, anon, authenticated, service_role;
grant execute on function kova_auth_guard.hosted_session_verified() to authenticated;

-- Caller is the Edge service after authentication and native MFA checks.
-- The service supplies verified JWT sub/session_id, never browser-selected IDs.
create function public.kova_hosted_verification(p_user uuid, p_session uuid, p_action text, p_input jsonb)
returns jsonb language plpgsql security definer set search_path = '' set statement_timeout = '5s' as $$
declare
  fail constant jsonb := '{"ok":false}';
  done constant jsonb := '{"ok":true}';
  active record;
  enabled boolean;
  granted boolean;
  manage boolean;
  challenge kova_hosted_guard.challenges%rowtype;
  v_digest text := p_input->>'hash';
  target uuid;
  v_kind text;
  at_time timestamptz;
  devices jsonb;
  pending jsonb;
  remaining integer := 0;
begin
  if p_user is null or p_session is null or p_action is null or jsonb_typeof(p_input) is distinct from 'object'
    or p_action not in ('allowed','status','enable','rotate','trust','revoke','disable','request',
      'approve','deny','check','recover','send','queued','verify') then return fail; end if;
  if p_action not in ('allowed', 'status') then
    perform pg_advisory_xact_lock(hashtextextended(p_user::text, 6106));
  end if;
  at_time := clock_timestamp();
  select exists(select 1 from kova_hosted_guard.enrollments where user_id = p_user) into enabled;
  if not enabled and p_action = 'allowed' then return done || '{"allowed":true}'::jsonb; end if;
  select * into active from kova_hosted_guard.live_sessions(p_user) s where s.session_id = p_session;
  if not found then
    if p_action = 'allowed' then return done || '{"allowed":false}'::jsonb; end if;
    return fail;
  end if;
  granted := active.approved_at is not null;
  manage := granted and active.fresh and active.approved_at > at_time - interval '10 minutes'
    and active.method <> 'recover';
  if p_action = 'allowed' then return done || jsonb_build_object('allowed', granted); end if;
  if p_action = 'status' then
    if granted then
      select count(*) into remaining from kova_hosted_guard.codes where user_id = p_user;
      select jsonb_agg(jsonb_build_object('id', s.device_id, 'current', s.session_id = p_session)
        order by s.approved_at desc) into devices
      from kova_hosted_guard.live_sessions(p_user) s where s.device_id is not null;
    end if;
    if active.device_id is not null then
      select jsonb_agg(jsonb_build_object('id', c.id, 'expiresAt', c.expires_at) order by c.expires_at)
        into pending from kova_hosted_guard.challenges c
        join kova_hosted_guard.live_sessions(p_user) s on s.session_id = c.session_id
        where c.user_id = p_user and c.session_id <> p_session and c.kind = 'device'
          and c.expires_at > at_time and c.attempts < 5 and c.approver is null;
    end if;
    return done || jsonb_strip_nulls(jsonb_build_object('enabled', enabled, 'required', enabled and not granted,
      'trusted', active.device_id is not null, 'sms', active.sms_allowed, 'remaining', remaining,
      'maskedPhone', case when active.sms_allowed then '••••' || right(active.phone, 4) end,
      'devices', coalesce(devices, '[]'::jsonb), 'pending', coalesce(pending, '[]'::jsonb),
      'canManage', manage, 'fresh', active.fresh));
  end if;

  if p_action in ('enable', 'rotate') then
    if not active.fresh or (p_action = 'enable' and enabled) or (p_action = 'rotate' and not manage)
      or jsonb_typeof(p_input->'hashes') is distinct from 'array' then return fail; end if;
    if jsonb_array_length(p_input->'hashes') <> 8 or (
      select count(distinct item) from jsonb_array_elements(p_input->'hashes') item
      where jsonb_typeof(item) = 'string' and item #>> '{}' ~ '^[0-9a-f]{64}$'
    ) <> 8 then return fail; end if;
    if p_action = 'enable' then
      insert into kova_hosted_guard.enrollments values (p_user, active.binding);
      insert into kova_hosted_guard.approvals values (p_user, p_session, at_time, 'enable', gen_random_uuid());
    else
      delete from kova_hosted_guard.codes where user_id = p_user;
      delete from kova_hosted_guard.approvals where user_id = p_user and method = 'recover';
    end if;
    insert into kova_hosted_guard.codes select p_user, value from jsonb_array_elements_text(p_input->'hashes');
    return done;
  end if;
  if not enabled then return fail; end if;
  if p_action in ('revoke','approve','deny','check') then
    if not coalesce(p_input->>'id' ~ '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$', false) then return fail; end if;
    target := (p_input->>'id')::uuid;
  end if;
  if p_action in ('request','approve','check','recover','send','queued','verify')
    and (jsonb_typeof(p_input->'hash') is distinct from 'string' or v_digest !~ '^[0-9a-f]{64}$') then return fail; end if;
  if p_action in ('trust','revoke','disable') then
    if not manage then return fail; end if;
    if p_action = 'disable' then
      delete from kova_hosted_guard.enrollments where user_id = p_user;
    elsif p_action = 'trust' then
      update kova_hosted_guard.approvals set device_id = gen_random_uuid()
        where user_id = p_user and session_id = p_session and device_id is null;
    else
      -- Recovery codes cannot administer verification. Require another live
      -- trusted session or independent SMS before removing the final device.
      -- A fresh manager can instead trust this session or explicitly disable.
      if not active.sms_allowed and not exists (
        select 1 from kova_hosted_guard.live_sessions(p_user) s
        where s.device_id is not null and s.device_id <> target
      ) then return fail; end if;
      delete from kova_hosted_guard.approvals where user_id = p_user and device_id = target;
    end if;
    if not found then return fail; end if;
    return done;
  end if;

  delete from kova_hosted_guard.challenges where user_id = p_user and expires_at <= at_time;
  delete from kova_hosted_guard.attempts where user_id = p_user and attempted_at <= at_time - interval '1 hour';

  if p_action in ('approve', 'deny') then
    if active.device_id is null then return fail; end if;
    select * into challenge from kova_hosted_guard.challenges c
      where c.id = target and c.user_id = p_user and c.session_id <> p_session
        and c.kind = 'device' and c.approver is null and c.attempts < 5
        and exists (select 1 from kova_hosted_guard.live_sessions(p_user) s
          where s.session_id = c.session_id and s.approved_at is null);
    if not found then return fail; end if;
    if p_action = 'deny' then
      delete from kova_hosted_guard.challenges where id = target;
    elsif challenge.digest <> v_digest then
      update kova_hosted_guard.challenges set attempts = attempts + 1 where id = target;
      return fail;
    else
      update kova_hosted_guard.challenges set approver = active.device_id where id = target;
    end if;
    return done;
  end if;

  -- No replacing a grant with a different method in the same session. In
  -- particular a recovered session cannot bootstrap itself into a trusted one.
  if granted then return fail; end if;
  if p_action in ('send','queued','verify') and not active.sms_allowed then return fail; end if;
  if p_action in ('send', 'request', 'recover') then
    if p_action = 'request' and not exists (
      select 1 from kova_hosted_guard.live_sessions(p_user) s
      where s.session_id <> p_session and s.device_id is not null
    ) then return fail; end if;
    if (select count(*) from kova_hosted_guard.attempts a where a.user_id = p_user and a.action = p_action
        and a.attempted_at > at_time - case when p_action = 'send' then interval '1 hour' else interval '15 minutes' end)
        >= (case when p_action = 'send' then 3 else 5 end)
      or (p_action = 'send' and exists (
        select 1 from kova_hosted_guard.attempts a where a.user_id = p_user and a.action = p_action
          and a.attempted_at > at_time - interval '60 seconds'
      )) then return fail; end if;
    insert into kova_hosted_guard.attempts values (p_user, p_action, at_time);
  end if;
  if p_action in ('send', 'request') then
    v_kind := case p_action when 'send' then 'sms' else 'device' end;
    -- Supersede outstanding SMS across the account; a new device request
    -- replaces only the requester's previous challenge.
    delete from kova_hosted_guard.challenges where user_id = p_user and kind = v_kind
      and (v_kind = 'sms' or session_id = p_session);
    insert into kova_hosted_guard.challenges (user_id, session_id, kind, digest, expires_at)
      values (p_user, p_session, v_kind, v_digest, at_time + interval '2 minutes') returning id into target;
    if p_action = 'send' then return done || jsonb_build_object('phone', active.phone); end if;
    return done || jsonb_build_object('id', target);
  end if;
  if p_action = 'queued' then
    update kova_hosted_guard.challenges set queued = true where user_id = p_user
      and session_id = p_session and kind = 'sms' and not queued and digest = v_digest;
    if not found then return fail; end if;
    return done;
  end if;

  if p_action = 'recover' then
    delete from kova_hosted_guard.codes where user_id = p_user and digest = v_digest;
    if not found then return fail; end if;
    v_kind := 'recover';
  elsif p_action in ('verify','check') then
    v_kind := case p_action when 'verify' then 'sms' else 'device' end;
    select * into challenge from kova_hosted_guard.challenges c where c.user_id = p_user
      and c.session_id = p_session and c.kind = v_kind and c.attempts < 5
      and ((v_kind = 'sms' and c.queued)
        or (v_kind = 'device' and c.id = target and exists (
          select 1 from kova_hosted_guard.live_sessions(p_user) s
          where s.session_id <> p_session and s.device_id = c.approver
        )));
    if not found then return fail; end if;
    if challenge.digest <> v_digest then
      update kova_hosted_guard.challenges set attempts = attempts + 1 where id = challenge.id;
      return fail;
    end if;
  else
    return fail;
  end if;
  delete from kova_hosted_guard.challenges where user_id = p_user and session_id = p_session;
  -- Purge an obsolete phone-bound grant and any approvals it issued.
  delete from kova_hosted_guard.approvals where user_id = p_user and session_id = p_session;
  insert into kova_hosted_guard.approvals (user_id, session_id, approved_at, method)
    values (p_user, p_session, at_time, v_kind);
  return done;
end
$$;
revoke all on function public.kova_hosted_verification(uuid,uuid,text,jsonb) from public, anon, authenticated, service_role;
grant execute on function public.kova_hosted_verification(uuid,uuid,text,jsonb) to service_role;

-- Restrict existing RLS surfaces without adding any allow policy or touching
-- internal service tables. Only requests with the authenticated role are gated.
do $$
declare target record;
begin
  for target in
    select n.nspname, c.relname from pg_catalog.pg_class c
    join pg_catalog.pg_namespace n on n.oid = c.relnamespace
    where c.relkind in ('r','p') and c.relrowsecurity
      and (n.nspname = 'public'
        or (n.nspname = 'storage' and c.relname in ('buckets','objects'))
        or (n.nspname = 'realtime' and c.relname = 'messages'))
    order by n.nspname, c.relname
  loop
    execute format(
      'create policy kova_hosted_session_guard on %I.%I as restrictive for all to authenticated using ((select kova_auth_guard.hosted_session_verified())) with check ((select kova_auth_guard.hosted_session_verified()))',
      target.nspname, target.relname
    );
  end loop;
end
$$;

-- Security-definer RPCs and owner-executed views can bypass RLS. Chain the
-- existing pre-request hook, preserving its security context and body intact.
create function kova_auth_guard.hosted_check_request() returns void
language plpgsql stable security invoker set search_path = '' as $$
begin
  perform kova_auth_guard.check_request();
  if current_user = 'authenticated' then
    if kova_auth_guard.hosted_session_verified() is not true then
      raise sqlstate 'PT403' using message = 'Session verification required.';
    end if;
  end if;
end
$$;
revoke all on function kova_auth_guard.hosted_check_request() from public, anon, authenticated, service_role;
grant execute on function kova_auth_guard.hosted_check_request() to anon, authenticated, service_role;

do $$
declare role_id oid; database_id oid;
begin
  select oid into role_id from pg_catalog.pg_roles where rolname = 'authenticator';
  select oid into database_id from pg_catalog.pg_database where datname = current_database();
  if not exists (
    select 1 from pg_catalog.pg_db_role_setting s where s.setrole = role_id and s.setdatabase = database_id
      and 'pgrst.db_pre_request=kova_auth_guard.check_request' = any(s.setconfig)
  ) or exists (
    select 1 from pg_catalog.pg_db_role_setting s cross join lateral unnest(s.setconfig) setting
    where s.setrole in (0,role_id) and s.setdatabase in (0,database_id)
      and setting like 'pgrst.db_pre_request=%'
      and setting not in ('pgrst.db_pre_request=', 'pgrst.db_pre_request=kova_auth_guard.check_request')
  ) then raise exception 'Unexpected PostgREST request guard'; end if;
  execute format('alter role authenticator in database %I set pgrst.db_pre_request = %L',
    current_database(), 'kova_auth_guard.hosted_check_request');
end
$$;
notify pgrst, 'reload config';
notify pgrst, 'reload schema';
