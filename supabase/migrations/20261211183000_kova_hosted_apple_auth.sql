-- Native Apple credentials use the existing hosted Supabase Auth authority.
-- No owned account, identity, credential or session functions are changed.
begin;

create table kova_private.auth_apple_challenges (
  challenge_digest bytea primary key check (octet_length(challenge_digest)=32),
  browser_digest bytea not null check (octet_length(browser_digest)=32),
  nonce_digest bytea not null check (octet_length(nonce_digest)=32),
  nonce_envelope text not null check (char_length(nonce_envelope) between 32 and 16384),
  created_at timestamptz not null,
  expires_at timestamptz not null check (expires_at>created_at),
  consumed_at timestamptz,
  finalized_at timestamptz,
  pending_provider_subject text,
  pending_refresh_envelope text,
  credential_staged_at timestamptz,
  check ((pending_provider_subject is null and pending_refresh_envelope is null and credential_staged_at is null)
    or (pending_provider_subject is not null and pending_refresh_envelope is not null and credential_staged_at is not null
      and char_length(pending_provider_subject) between 1 and 512
      and char_length(pending_refresh_envelope) between 32 and 16384))
);
create index auth_apple_challenges_expiry_idx on kova_private.auth_apple_challenges(expires_at);

create table kova_private.auth_apple_tokens (
  identity_id uuid primary key references auth.identities(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  provider_subject text not null check (char_length(provider_subject) between 1 and 512),
  refresh_envelope text not null check (char_length(refresh_envelope) between 32 and 16384),
  updated_at timestamptz not null
);
create index auth_apple_tokens_user_idx on kova_private.auth_apple_tokens(user_id);

-- Deliberately no user FK: a confirmed account/identity deletion retains only
-- this encrypted credential until Apple acknowledges revocation.
create table kova_private.auth_apple_revocations (
  id uuid primary key default gen_random_uuid(),
  refresh_envelope text not null check (char_length(refresh_envelope) between 32 and 16384),
  created_at timestamptz not null default now(),
  available_at timestamptz not null default now(),
  lease_id uuid,
  lease_until timestamptz,
  attempts integer not null default 0 check (attempts>=0),
  -- Only failed sign-in entries carry these suppression fields. An account or
  -- identity deletion always queues an unconditional revocation.
  provider_subject text not null check (char_length(provider_subject) between 1 and 512),
  failed_staged_at timestamptz
);
create index auth_apple_revocations_due_idx on kova_private.auth_apple_revocations(available_at);

-- GoTrue creates a new OAuth user and its first identity in one transaction.
-- Record that transaction instead of guessing from timestamps or mutable xmin.
-- This marker is removed when the first Apple identity is inserted.
create table kova_private.auth_apple_user_births (
  user_id uuid primary key references auth.users(id) on delete cascade,
  creation_transaction xid8 not null
);

do $$ declare t text; begin
  foreach t in array array['auth_apple_challenges','auth_apple_tokens',
    'auth_apple_revocations','auth_apple_user_births'] loop
    execute format('alter table kova_private.%I enable row level security',t);
    execute format('revoke all on table kova_private.%I from public,anon,authenticated,service_role',t);
  end loop;
end $$;

create function kova_private.apple_digest(p_hex text)
returns bytea language plpgsql immutable security definer set search_path='' as $$
begin
  if p_hex is null or p_hex !~ '^[a-f0-9]{64}$' then raise exception 'apple_digest_invalid'; end if;
  return decode(p_hex,'hex');
end $$;

create function kova_private.apple_principal_available(p_user uuid,p_now timestamptz)
returns boolean language sql stable security definer set search_path='' as $$
  select exists(select 1 from auth.users where id=p_user and deleted_at is null
    and not coalesce(is_anonymous,false) and (banned_until is null or banned_until<=p_now)
    and coalesce(raw_app_meta_data->>'provider','')<>'kova_shadow')
    and not exists(select 1 from public.banned_users where user_id=p_user)
    and not exists(select 1 from public.account_deletion_fences where user_id=p_user)
    and not exists(select 1 from public.kova_policy_accounts where user_id=p_user and state in ('finalizing','deleted'))
    and not exists(select 1 from kova_private.auth_legacy_retirements where account_id=p_user)
$$;

create function kova_private.record_apple_user_birth()
returns trigger language plpgsql security definer set search_path='' as $$
begin
  if new.raw_app_meta_data->>'provider'='apple' then
    insert into kova_private.auth_apple_user_births(user_id,creation_transaction)
      values(new.id,pg_current_xact_id());
  end if;
  return new;
end $$;
create trigger record_apple_user_birth after insert on auth.users
  for each row execute function kova_private.record_apple_user_birth();

create function kova_private.guard_hosted_apple_identity()
returns trigger language plpgsql security definer set search_path='' as $$
begin
  if new.provider<>'apple' and (tg_op='INSERT' or old.provider<>'apple') then return new; end if;
  if tg_op='UPDATE' and (new.provider is distinct from old.provider
    or new.provider_id is distinct from old.provider_id or new.user_id is distinct from old.user_id
    or new.id is distinct from old.id) then raise exception 'apple_identity_binding_immutable'; end if;
  if new.provider<>'apple' or new.provider_id is null
    or char_length(new.provider_id) not between 1 and 512
    or new.provider_id !~ '^[A-Za-z0-9._-]+$'
    or (new.identity_data->>'sub' is not null and new.identity_data->>'sub'<>new.provider_id) then
    raise exception 'apple_identity_invalid';
  end if;
  -- Same lock order as account cleanup: Auth row, then its lifecycle advisory lock.
  perform 1 from auth.users where id=new.user_id for update;
  if not found then raise exception 'apple_account_unavailable'; end if;
  perform pg_advisory_xact_lock(hashtextextended(new.user_id::text,20260903204500));
  perform pg_advisory_xact_lock(hashtextextended('apple_subject:'||new.provider_id,20261211183000));
  if not kova_private.apple_principal_available(new.user_id,clock_timestamp()) then
    raise exception 'apple_account_unavailable';
  end if;
  if exists(select 1 from kova_private.auth_apple_revocations where provider_subject=new.provider_id
    and (failed_staged_at is null or lease_until>clock_timestamp())) then
    raise exception 'apple_revocation_pending';
  end if;
  if (tg_op='INSERT' or new.last_sign_in_at is distinct from old.last_sign_in_at)
    and not exists(select 1 from kova_private.auth_apple_challenges where pending_provider_subject=new.provider_id
      and pending_refresh_envelope is not null and finalized_at is null and expires_at>clock_timestamp()) then
    raise exception 'apple_verified_grant_required';
  end if;
  if tg_op='INSERT' then
    -- Returning logins update their exact existing identity. A new Apple subject
    -- must never attach to an established account by matching its email address,
    -- including when someone calls the public GoTrue endpoint directly.
    if not exists(select 1 from kova_private.auth_apple_user_births
        where user_id=new.user_id and creation_transaction=pg_current_xact_id())
      or exists(select 1 from auth.identities where user_id=new.user_id) then
      raise exception 'apple_existing_account_link_forbidden';
    end if;
    delete from kova_private.auth_apple_user_births where user_id=new.user_id;
  end if;
  return new;
end $$;
create trigger guard_hosted_apple_identity before insert or update on auth.identities
  for each row execute function kova_private.guard_hosted_apple_identity();

create function public.kova_auth_create_apple_challenge(
  p_challenge_digest_hex text,p_browser_digest_hex text,p_nonce_digest_hex text,
  p_nonce_envelope text,p_expires_at timestamptz,p_now timestamptz default now()
) returns boolean language plpgsql security definer set search_path='' set statement_timeout='5s' as $$
begin
  if p_now is null or not isfinite(p_now) or p_expires_at is null or not isfinite(p_expires_at)
    or p_expires_at<=p_now or p_expires_at>p_now+interval '5 minutes'
    or p_nonce_envelope is null or char_length(p_nonce_envelope) not between 32 and 16384 then
    raise exception 'apple_challenge_invalid';
  end if;
  delete from kova_private.auth_apple_challenges
    where expires_at<p_now-interval '1 day' and pending_refresh_envelope is null;
  insert into kova_private.auth_apple_challenges
    (challenge_digest,browser_digest,nonce_digest,nonce_envelope,created_at,expires_at)
  values(kova_private.apple_digest(p_challenge_digest_hex),kova_private.apple_digest(p_browser_digest_hex),
    kova_private.apple_digest(p_nonce_digest_hex),p_nonce_envelope,p_now,p_expires_at);
  return true;
end $$;

-- Persist the provider grant before attempting GoTrue. If the process stops
-- after remote account/session creation, the revocation worker can still settle
-- the encrypted credential without claiming that sign-in completed.
create function public.kova_auth_stage_apple_credentials(
  p_challenge_digest_hex text,p_provider_subject text,p_refresh_envelope text,
  p_now timestamptz default now()
) returns boolean language plpgsql security definer set search_path='' set statement_timeout='5s' as $$
begin
  if p_now is null or not isfinite(p_now) or p_provider_subject is null
    or char_length(p_provider_subject) not between 1 and 512 or p_provider_subject !~ '^[A-Za-z0-9._-]+$'
    or p_refresh_envelope is null or char_length(p_refresh_envelope) not between 32 and 16384 then
    raise exception 'apple_identity_invalid';
  end if;
  update kova_private.auth_apple_challenges c set pending_provider_subject=p_provider_subject,
    pending_refresh_envelope=p_refresh_envelope,credential_staged_at=p_now
    where c.challenge_digest=kova_private.apple_digest(p_challenge_digest_hex)
      and c.consumed_at is not null and c.consumed_at<=p_now and c.expires_at>p_now
      and c.finalized_at is null and c.pending_refresh_envelope is null;
  if not found then raise exception 'apple_challenge_invalid'; end if;
  return true;
end $$;

create function public.kova_auth_reject_apple_challenge(
  p_challenge_digest_hex text,p_now timestamptz default now()
) returns boolean language plpgsql security definer set search_path='' set statement_timeout='5s' as $$
declare c kova_private.auth_apple_challenges%rowtype;
begin
  if p_now is null or not isfinite(p_now) then raise exception 'apple_challenge_invalid'; end if;
  select * into c from kova_private.auth_apple_challenges
    where challenge_digest=kova_private.apple_digest(p_challenge_digest_hex)
      and finalized_at is null and pending_refresh_envelope is not null for update;
  if not found then return false; end if;
  if not exists(select 1 from kova_private.auth_apple_tokens t
    where t.provider_subject=c.pending_provider_subject and t.updated_at>=c.credential_staged_at) then
    insert into kova_private.auth_apple_revocations(refresh_envelope,provider_subject,failed_staged_at)
      values(c.pending_refresh_envelope,c.pending_provider_subject,c.credential_staged_at);
  end if;
  update kova_private.auth_apple_challenges set finalized_at=p_now,nonce_envelope=repeat('0',32),
    pending_provider_subject=null,pending_refresh_envelope=null,credential_staged_at=null
    where challenge_digest=c.challenge_digest;
  return true;
end $$;

create function public.kova_auth_consume_apple_challenge(
  p_challenge_digest_hex text,p_browser_digest_hex text,p_now timestamptz default now()
) returns table(nonce_digest_hex text,nonce_envelope text)
language plpgsql security definer set search_path='' set statement_timeout='5s' as $$
begin
  if p_now is null or not isfinite(p_now) then raise exception 'apple_challenge_invalid'; end if;
  return query update kova_private.auth_apple_challenges c set consumed_at=p_now
    where c.challenge_digest=kova_private.apple_digest(p_challenge_digest_hex)
      and c.browser_digest=kova_private.apple_digest(p_browser_digest_hex)
      and c.created_at<=p_now and c.expires_at>p_now and c.consumed_at is null
    returning encode(c.nonce_digest,'hex'),c.nonce_envelope;
  if not found then raise exception 'apple_challenge_invalid'; end if;
end $$;

create function public.kova_auth_check_apple_target(
  p_provider_subject text,p_email text,p_now timestamptz default now()
) returns table(account_id uuid)
language plpgsql security definer set search_path='' set statement_timeout='5s' as $$
declare target uuid; normalized text:=nullif(lower(btrim(p_email)),'');
begin
  if p_now is null or not isfinite(p_now) or p_provider_subject is null
    or char_length(p_provider_subject) not between 1 and 512
    or p_provider_subject !~ '^[A-Za-z0-9._-]+$'
    or (normalized is not null and (char_length(normalized) not between 3 and 320
      or normalized !~ '^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$')) then
    raise exception 'apple_identity_invalid';
  end if;
  if exists(select 1 from kova_private.auth_apple_revocations where provider_subject=p_provider_subject
    and (failed_staged_at is null or lease_until>p_now)) then raise exception 'apple_revocation_pending'; end if;
  select i.user_id into target from auth.identities i
    where i.provider='apple' and i.provider_id=p_provider_subject;
  if found then
    if not kova_private.apple_principal_available(target,p_now)
      or not exists(select 1 from auth.users where id=target and email_confirmed_at is not null)
      then raise exception 'apple_account_unavailable'; end if;
    return query select target;
  else
    if normalized is null then raise exception 'apple_identity_invalid'; end if;
    if exists(select 1 from auth.users where lower(email)=normalized)
      or exists(select 1 from auth.identities where lower(identity_data->>'email')=normalized) then
      raise exception 'apple_existing_account_link_forbidden' using errcode='KVA02';
    end if;
    return query select null::uuid;
  end if;
end $$;

create function public.kova_auth_finish_apple(
  p_challenge_digest_hex text,p_user_id uuid,p_provider_subject text,
  p_refresh_envelope text,p_now timestamptz default now()
) returns boolean language plpgsql security definer set search_path='' set statement_timeout='10s' as $$
declare identity_id uuid;
begin
  if p_now is null or not isfinite(p_now) or p_user_id is null or p_provider_subject is null
    or char_length(p_provider_subject) not between 1 and 512
    or p_provider_subject !~ '^[A-Za-z0-9._-]+$'
    or p_refresh_envelope is null or char_length(p_refresh_envelope) not between 32 and 16384 then
    raise exception 'apple_identity_invalid';
  end if;
  perform 1 from auth.users where id=p_user_id for update;
  if not found then raise exception 'apple_account_unavailable'; end if;
  perform pg_advisory_xact_lock(hashtextextended(p_user_id::text,20260903204500));
  if not kova_private.apple_principal_available(p_user_id,p_now)
    or not exists(select 1 from auth.users where id=p_user_id and email_confirmed_at is not null) then
    raise exception 'apple_account_unavailable';
  end if;
  perform 1 from kova_private.auth_apple_challenges c
    where c.challenge_digest=kova_private.apple_digest(p_challenge_digest_hex)
      and c.consumed_at is not null and c.consumed_at<=p_now
      and c.expires_at>p_now and c.finalized_at is null
      and c.pending_provider_subject=p_provider_subject and c.pending_refresh_envelope=p_refresh_envelope for update;
  if not found then raise exception 'apple_challenge_invalid'; end if;
  perform pg_advisory_xact_lock(hashtextextended('apple_subject:'||p_provider_subject,20261211183000));
  if exists(select 1 from kova_private.auth_apple_revocations where provider_subject=p_provider_subject
    and (failed_staged_at is null or lease_until>p_now)) then raise exception 'apple_revocation_pending'; end if;
  select i.id into identity_id from auth.identities i where i.user_id=p_user_id
    and i.provider='apple' and i.provider_id=p_provider_subject
    and i.identity_data->>'sub'=p_provider_subject for key share;
  if not found then raise exception 'apple_identity_binding_invalid'; end if;
  insert into kova_private.auth_apple_tokens(identity_id,user_id,provider_subject,refresh_envelope,updated_at)
    values(identity_id,p_user_id,p_provider_subject,p_refresh_envelope,p_now)
    on conflict on constraint auth_apple_tokens_pkey do update
      set refresh_envelope=excluded.refresh_envelope,updated_at=excluded.updated_at
      where kova_private.auth_apple_tokens.user_id=excluded.user_id
        and kova_private.auth_apple_tokens.provider_subject=excluded.provider_subject;
  if not found then raise exception 'apple_identity_binding_invalid'; end if;
  update kova_private.auth_apple_challenges set finalized_at=p_now,
    nonce_envelope=repeat('0',32),pending_provider_subject=null,pending_refresh_envelope=null,credential_staged_at=null
    where challenge_digest=kova_private.apple_digest(p_challenge_digest_hex);
  return true;
end $$;

create function kova_private.queue_apple_revocation()
returns trigger language plpgsql security definer set search_path='' as $$
begin
  insert into kova_private.auth_apple_revocations(refresh_envelope,provider_subject)
    values(old.refresh_envelope,old.provider_subject);
  return old;
end $$;
create trigger auth_apple_revocation_on_delete before delete on kova_private.auth_apple_tokens
  for each row execute function kova_private.queue_apple_revocation();

create function public.kova_auth_claim_apple_revocation(p_lease_id uuid,p_now timestamptz default now())
returns table(id uuid,refresh_envelope text)
language plpgsql security definer set search_path='' set statement_timeout='5s' as $$
declare candidate kova_private.auth_apple_revocations%rowtype; expired_digest bytea;
begin
  if p_lease_id is null or p_now is null or not isfinite(p_now) then raise exception 'apple_revocation_invalid'; end if;
  for expired_digest in select c.challenge_digest from kova_private.auth_apple_challenges c
    where c.pending_refresh_envelope is not null and c.finalized_at is null and c.expires_at<=p_now
    order by c.expires_at for update skip locked limit 3 loop
    perform public.kova_auth_reject_apple_challenge(encode(expired_digest,'hex'),p_now);
  end loop;
  -- Recheck queued failed sign-ins too: a later successful retention supersedes
  -- their grant. Unconditional account-deletion entries are never suppressed.
  for candidate in select r.* from kova_private.auth_apple_revocations r
    where r.available_at<=p_now and (r.lease_until is null or r.lease_until<=p_now)
    order by r.created_at,r.id for update skip locked limit 3 loop
    perform pg_advisory_xact_lock(hashtextextended('apple_subject:'||candidate.provider_subject,20261211183000));
    if candidate.failed_staged_at is not null and exists(select 1 from kova_private.auth_apple_tokens t
      where t.provider_subject=candidate.provider_subject and t.updated_at>=candidate.failed_staged_at) then
      delete from kova_private.auth_apple_revocations r where r.id=candidate.id;
      continue;
    end if;
    return query update kova_private.auth_apple_revocations r
      set lease_id=p_lease_id,lease_until=p_now+interval '1 minute',attempts=r.attempts+1
      where r.id=candidate.id returning r.id,r.refresh_envelope;
    return;
  end loop;
end $$;

create function public.kova_auth_ack_apple_revocation(
  p_id uuid,p_lease_id uuid,p_revoked boolean,p_now timestamptz default now()
) returns boolean language plpgsql security definer set search_path='' set statement_timeout='5s' as $$
begin
  if p_id is null or p_lease_id is null or p_revoked is null or p_now is null or not isfinite(p_now) then
    raise exception 'apple_revocation_invalid';
  end if;
  if p_revoked then
    delete from kova_private.auth_apple_revocations r where r.id=p_id and r.lease_id=p_lease_id
      and r.lease_until>p_now;
  else
    update kova_private.auth_apple_revocations r set lease_id=null,lease_until=null,
      available_at=p_now+interval '5 minutes' where r.id=p_id and r.lease_id=p_lease_id and r.lease_until>p_now;
  end if;
  return found;
end $$;

-- Availability is derived from installed database protections, never a manual
-- readiness environment variable. A missing/disabled trigger fails closed.
create function public.kova_auth_apple_ready()
returns boolean language sql stable security definer set search_path='' set statement_timeout='5s' as $$
  select (select count(*) from pg_trigger t where not t.tgisinternal and t.tgenabled='O' and (
    (t.tgrelid='auth.users'::regclass and t.tgname='record_apple_user_birth' and t.tgtype=5
      and t.tgfoid=to_regprocedure('kova_private.record_apple_user_birth()'))
    or (t.tgrelid='auth.identities'::regclass and t.tgname='guard_hosted_apple_identity' and t.tgtype=23
      and t.tgfoid=to_regprocedure('kova_private.guard_hosted_apple_identity()'))
    or (t.tgrelid='kova_private.auth_apple_tokens'::regclass and t.tgname='auth_apple_revocation_on_delete' and t.tgtype=11
      and t.tgfoid=to_regprocedure('kova_private.queue_apple_revocation()'))))=3
    and (select count(*) from pg_class c join pg_namespace n on n.oid=c.relnamespace
      where n.nspname='kova_private' and c.relname in ('auth_apple_challenges','auth_apple_tokens',
        'auth_apple_revocations','auth_apple_user_births') and c.relrowsecurity
        and not has_table_privilege('anon',c.oid,'SELECT,INSERT,UPDATE,DELETE')
        and not has_table_privilege('authenticated',c.oid,'SELECT,INSERT,UPDATE,DELETE')
        and not has_table_privilege('service_role',c.oid,'SELECT,INSERT,UPDATE,DELETE'))=4
    and (select count(*) from pg_constraint where contype='f' and confdeltype='c'
      and conrelid='kova_private.auth_apple_tokens'::regclass
      and confrelid in ('auth.users'::regclass,'auth.identities'::regclass))=2
$$;

revoke all on function kova_private.apple_digest(text),
  kova_private.apple_principal_available(uuid,timestamptz),kova_private.record_apple_user_birth(),
  kova_private.guard_hosted_apple_identity(),kova_private.queue_apple_revocation()
  from public,anon,authenticated,service_role;
revoke all on function
  public.kova_auth_create_apple_challenge(text,text,text,text,timestamptz,timestamptz),
  public.kova_auth_consume_apple_challenge(text,text,timestamptz),
  public.kova_auth_stage_apple_credentials(text,text,text,timestamptz),
  public.kova_auth_reject_apple_challenge(text,timestamptz),
  public.kova_auth_check_apple_target(text,text,timestamptz),
  public.kova_auth_finish_apple(text,uuid,text,text,timestamptz),
  public.kova_auth_claim_apple_revocation(uuid,timestamptz),
  public.kova_auth_ack_apple_revocation(uuid,uuid,boolean,timestamptz),
  public.kova_auth_apple_ready()
  from public,anon,authenticated;
grant execute on function
  public.kova_auth_create_apple_challenge(text,text,text,text,timestamptz,timestamptz),
  public.kova_auth_consume_apple_challenge(text,text,timestamptz),
  public.kova_auth_stage_apple_credentials(text,text,text,timestamptz),
  public.kova_auth_reject_apple_challenge(text,timestamptz),
  public.kova_auth_check_apple_target(text,text,timestamptz),
  public.kova_auth_finish_apple(text,uuid,text,text,timestamptz),
  public.kova_auth_claim_apple_revocation(uuid,timestamptz),
  public.kova_auth_ack_apple_revocation(uuid,uuid,boolean,timestamptz),
  public.kova_auth_apple_ready()
  to service_role;
commit;
