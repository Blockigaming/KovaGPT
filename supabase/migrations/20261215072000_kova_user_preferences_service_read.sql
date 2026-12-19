-- Server-side Lockdown checks, browser preferences, and account export read
-- this existing owner-scoped table through service_role. Keep preference
-- writes in the authenticated owner path and deletion in the Auth cascade.
grant select on table public.user_preferences to service_role;
