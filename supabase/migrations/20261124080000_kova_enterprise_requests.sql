begin;

create table public.kova_enterprise_requests (
  id uuid primary key default gen_random_uuid(),
  status text not null default 'submitted' check (status = 'submitted'),
  email text not null check (length(email) between 4 and 254),
  organization_name text not null check (length(organization_name) between 2 and 160),
  contact_name text not null check (length(contact_name) between 2 and 120),
  details jsonb not null check (jsonb_typeof(details) = 'object' and pg_column_size(details) <= 24000),
  fingerprint text not null check (fingerprint ~ '^[a-f0-9]{64}$'),
  created_at timestamptz not null default now(),
  email_body jsonb not null check (jsonb_typeof(email_body) = 'object' and pg_column_size(email_body) <= 24000),
  email_status text not null default 'queued' check (email_status in (
    'queued', 'provider_accepted', 'delivered', 'failed', 'delivery_unconfirmed'
  )),
  email_attempts integer not null default 0 check (email_attempts between 0 and 8),
  email_first_attempt_at timestamptz,
  email_next_attempt_at timestamptz not null default now(),
  email_lease_id uuid,
  email_lease_until timestamptz,
  email_provider_id text,
  email_accepted_at timestamptz,
  email_delivered_at timestamptz,
  email_error_code text
);
alter table public.kova_enterprise_requests enable row level security;
revoke all on public.kova_enterprise_requests from public, anon, authenticated;
grant select, insert, update on public.kova_enterprise_requests to service_role;
create index kova_enterprise_requests_fingerprint_idx
  on public.kova_enterprise_requests(fingerprint, created_at desc);
create index kova_enterprise_requests_due_idx
  on public.kova_enterprise_requests(email_next_attempt_at, created_at)
  where email_status in ('queued', 'provider_accepted');

alter table public.app_notifications drop constraint app_notifications_type_check;
alter table public.app_notifications add constraint app_notifications_type_check check (type in (
  'task_result','task_failure','connector_reauth','shared_chat','project_invitation',
  'project_role_change','billing_issue','usage_threshold','deep_research_complete','file_processing',
  'security_alert','enterprise_request'
));

create function public.submit_kova_enterprise_request(
  p_id uuid, p_details jsonb, p_fingerprint text, p_email_body jsonb, p_admin_ids uuid[]
) returns uuid language plpgsql security invoker set search_path = '' as $$
declare request_id uuid;
begin
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(p_fingerprint, 0));
  select id into request_id from public.kova_enterprise_requests
    where fingerprint = p_fingerprint and created_at > pg_catalog.now() - interval '24 hours'
    order by created_at desc limit 1;
  if found then return request_id; end if;

  insert into public.kova_enterprise_requests(id, email, organization_name, contact_name, details, fingerprint, email_body)
    values (p_id, p_details->>'email', p_details->>'organizationName', p_details->>'contactName',
      p_details, p_fingerprint, p_email_body)
    returning id into request_id;

  insert into public.app_notifications(owner_id, type, title, safe_preview, action_url, source_entity)
    select distinct admin_id, 'enterprise_request', 'New Enterprise request',
      'Open Enterprise administration to review the request.', '/enterprise-sales',
      'enterprise-request:' || request_id::text
    from pg_catalog.unnest(p_admin_ids) as admin_id
    where kova_private.auth_user_exists(admin_id);
  return request_id;
end;
$$;

create function public.claim_kova_enterprise_request_email()
returns jsonb language plpgsql security invoker set search_path = '' as $$
declare request_record public.kova_enterprise_requests;
begin
  with next_due as (
    select id from public.kova_enterprise_requests
      where email_status in ('queued', 'provider_accepted') and email_next_attempt_at <= pg_catalog.now()
        and (email_lease_until is null or email_lease_until <= pg_catalog.now())
      order by email_next_attempt_at, created_at
      limit 1 for update skip locked
  )
  update public.kova_enterprise_requests r
    set email_lease_id = gen_random_uuid(), email_lease_until = pg_catalog.now() + interval '2 minutes',
        email_attempts = case when r.email_status = 'queued' and r.email_attempts < 8
          then r.email_attempts + 1 else r.email_attempts end,
        email_first_attempt_at = coalesce(r.email_first_attempt_at, pg_catalog.now())
    from next_due where r.id = next_due.id
    returning r.* into request_record;
  if not found then return null; end if;
  return to_jsonb(request_record);
end;
$$;

revoke all on function public.submit_kova_enterprise_request(uuid,jsonb,text,jsonb,uuid[]),
  public.claim_kova_enterprise_request_email() from public, anon, authenticated;
grant execute on function public.submit_kova_enterprise_request(uuid,jsonb,text,jsonb,uuid[]),
  public.claim_kova_enterprise_request_email() to service_role;

commit;
