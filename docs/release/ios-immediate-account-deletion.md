# Immediate account deletion: release evidence and activation gate

The existing 30-day recovery option remains available. A separate in-app
confirmation requests immediate irreversible finalization through the original
account deletion worker; the HTTP endpoint never deletes Auth records or calls
Stripe itself. A successful request means cleanup is pending, not complete.
The user must separately manage Apple subscriptions.

The implementation stays disabled unless
`KOVA_SELF_SERVICE_IMMEDIATE_DELETION_ENABLED=true` is explicitly set **after**
the forward migration `20261216193000_kova_user_immediate_account_deletion.sql`
has been applied and qualified. Do not set the flag on production simply because
the code merges.

Before production activation, use a disposable staging-only account and:

- Verify the actual authenticated Supabase access token contains same-owner AMR
  evidence that matches the supported authentication methods. Verify password,
  supported OAuth, and an MFA-enabled account; a refreshed token alone cannot
  satisfy the requirement.
- Check the Data settings control on iPhone/iPad and the web. Confirm the 30-day
  path continues to schedule and recover. Confirm the immediate action explicitly
  warns about separate Apple subscription cancellation and demands DELETE NOW.
- Verify cross-origin, other-owner, stale-auth and missing-confirmation requests
  cannot create the marker; the browser has no SQL access.
- Verify accepted immediate requests become finalizing and cannot recover.
  Verify the existing worker claims the due account without waiting 30 days,
  respects checkout/customer reconciliation, creates the durable fence, retires
  the correct billing records and cleans the disposable account using normal
  worker authorization. Verify absence of unrelated-account changes.
- Check actual email/support and user-facing status as applicable. Never label
  an accepted request as completed before authoritative cleanup.
- Verify privacy/terms and App Store review evidence before turning on the
  production flag. Do not bypass existing billing and deletion safety gates.

The embedded database tests exercise real SQL locally, not production Postgres
concurrency, deployed migrations, live billing, or a physical iPhone.
