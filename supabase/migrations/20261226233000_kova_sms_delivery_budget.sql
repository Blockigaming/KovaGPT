-- An independent, conservative rolling limit; no phone numbers or OTPs are stored.
create table public.kova_sms_delivery_reservations (
  request_hash text primary key check (request_hash ~ '^[0-9a-f]{64}$'),
  destination_hash text not null check (destination_hash ~ '^[0-9a-f]{64}$'),
  created_at timestamptz not null default statement_timestamp()
);
alter table public.kova_sms_delivery_reservations enable row level security;
revoke all on public.kova_sms_delivery_reservations from public, anon, authenticated;

create or replace function public.kova_reserve_sms_delivery(p_request_hash text, p_destination_hash text)
returns boolean
language plpgsql security definer
set search_path = pg_catalog, public
as $$
declare
  v_now timestamptz := statement_timestamp();
begin
  if p_request_hash is null or p_destination_hash is null
    or p_request_hash !~ '^[0-9a-f]{64}$' or p_destination_hash !~ '^[0-9a-f]{64}$' then
    raise exception 'invalid_sms_reservation';
  end if;
  -- Serialize admissions, not network calls. Keep failed or ambiguous sends charged
  -- against the budget to prevent a retry storm from consuming paid messages.
  perform pg_advisory_xact_lock(746128601);
  delete from public.kova_sms_delivery_reservations where created_at < v_now - interval '31 days';
  if exists (select 1 from public.kova_sms_delivery_reservations where request_hash = p_request_hash)
    or (select count(*) from public.kova_sms_delivery_reservations) >= 450
    or (select count(*) from public.kova_sms_delivery_reservations where created_at >= v_now - interval '1 hour') >= 25
    or (select count(*) from public.kova_sms_delivery_reservations where destination_hash = p_destination_hash and created_at >= v_now - interval '1 hour') >= 3
  then return false;
  end if;
  insert into public.kova_sms_delivery_reservations(request_hash, destination_hash, created_at)
  values (p_request_hash, p_destination_hash, v_now);
  return true;
end;
$$;
revoke all on function public.kova_reserve_sms_delivery(text, text) from public, anon, authenticated;
grant execute on function public.kova_reserve_sms_delivery(text, text) to service_role;
