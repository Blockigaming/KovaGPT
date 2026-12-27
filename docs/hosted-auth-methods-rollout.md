# Hosted authentication methods: release gates

This change does not switch authentication authority, change account security
settings, or automatically enable phone-number authentication. Existing password, email
links, OAuth, password reset and authenticator verification remain available.

- Hosted email verification calls the provider's `verifyOtp` API. The supplied
  `supabase/templates/magic-link-with-code.html` is a review-only template;
  it does not update the hosted settings automatically. Back up the hosted
  template, review/apply it on staging, and verify real delivery of both link
  and numeric token, expiry, replay prevention, and existing-account-only login.
  Continue to enforce hosted MFA before access to protected resources.
- Hosted passkey login uses the existing SDK and only appears when the provider
  reports support and the browser supports WebAuthn. Verify registration and
  sign-in using real authenticators across supported platforms on staging,
  including cancellation, incorrect credentials and MFA policy.
- Hosted recovery codes and trusted-device approval are not implemented by
  this change. Do not expose fake method choices or treat notification
  delivery as authentication. The existing owned-auth recovery implementation
  is separate and cannot safely be enabled through an authentication-authority
  cutover without the gates in `docs/kova-owned-auth.md`. Device approval
  requires a short-lived single-use server challenge, a previously trusted
  authenticated device, explicit user approval, binding to the requesting
  login, revocation, replay prevention, rate limits and audit events.
- Run existing CI checks without reducing coverage and verify these changes
  on staging before requesting production release. Coordinate with other
  pending auth route changes before merging.

## SMS delivery and phone sign-in

Contiguity advertises a recurring 500-SMS free quota with a hard stop. Its free
plan is marketed for side projects/testing: confirm commercial-production
eligibility, account eligibility, and privacy/terms with the provider before
activating it. No paid subscription or auto-recharge is authorized.

- Apply the reviewed SMS reservation migration to the staging project only.
- Use a dedicated free Contiguity account/key. Configure
  `CONTIGUITY_API_KEY` and `SEND_SMS_HOOK_SECRET` exclusively in Edge Function
  secrets; never commit or expose them to the browser. Deploy
  `kova-send-sms`, then set the signed Supabase Send SMS hook. Keep automatic
  phone confirmation disabled. Configure an isolated Cloudflare Turnstile widget and provider throttling. The public widget sitekey is `KOVA_STAGING_CAPTCHA_SITE_KEY` in the GitHub staging environment, passed as `VITE_KOVA_HOSTED_CAPTCHA_SITE_KEY`; store the matching private secret only in Supabase Attack Protection. Verify password sign-in, signup, password reset, and email/SMS code requests against the same challenge before enabling the provider. No test key is acceptable for real staging.
- The hook sends Supabase's code unchanged; it is not a new OTP authority.
  Atomic reservations cap sends at 450 per rolling 31 days, 25 per hour
  globally, and 3 per destination per hour, including failed sends. It rejects
  replay and phone-only users; it stores keyed hashes, not numbers or codes.
  Use the provider's hard free-plan stop across all environments.
- Only after validating real SMS delivery and the verified-phone existing-user
  login, set the staging environment variable `KOVA_STAGING_PHONE_AUTH_ENABLED=true` for the GitHub staging image build (the Docker build flag defaults to false). Verify
  phone association/confirmation, nonexistent numbers, expiry/replay, wrong
  codes, logout, account switching and required MFA. The existing account's
  verified email is mandatory. Do not enable phone-only account creation.
- Supabase phone MFA is a separate paid add-on (not authorized). Phone login is
  a primary factor, never a substitute for a verified existing MFA factor.
  Recovery codes, device approval and free phone MFA need a reviewed owned-auth
  implementation and migration, not a bypass of the hosted AAL2 gate.
