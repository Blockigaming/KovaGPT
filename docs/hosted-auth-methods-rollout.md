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
- Supabase remains the only identity provider. The opt-in KovaGPT check runs
  after Supabase sign-in and any native MFA. Its eight one-use recovery codes,
  trusted sessions and optional SMS challenges grant access to this app only.
  None of these can recover a lost native Supabase authenticator or raise the
  provider assurance level. Enroll a backup authenticator for native recovery.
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

## Staging sign-in verification

The additional check is scoped to the Supabase staging project in
`hostedVerificationProject`. Deploy the migration and service-only
`kova-hosted-verification` Edge Function together before the web candidate.
The existing signed hook and the function share one Contiguity quota.
No self-hosted auth service or new login authority is involved.

- On the Azure staging app, verify that `AZURE_ENVIRONMENT=staging` and
  `KOVA_STAGING_PUBLIC_ORIGIN` matches the public HTTPS origin exactly, with
  no trailing slash. The app and Edge Function must use the same staging
  Supabase project and its server-side service role key. Never include that
  key in the browser build. Before enrollment, check that a signed-in browser
  receives a successful status response through the Azure proxy.
- With a recently authenticated session, link and verify a phone before
  opting into the check if SMS should be available. Enabling it trusts that
  Supabase session. Save the eight recovery codes before closing settings.
  Only their digests persist. Regeneration invalidates the previous set.
- Test sign-in in a separate browser. For device approval, open Security
  on the trusted device, refresh requests, and match the six digits displayed
  by the requesting browser. Then check approval on that browser. Requests
  expire after two minutes. Signing out removes trust for that session.
- SMS verification only works with an unchanged, previously confirmed number
  and an independent first sign-in method. Generic OTP sign-ins never get
  another SMS as proof. A provider queue response is insufficient for login.
- Test recovery, reuse, expiry, changing account, denial and revocation.
  Recovered sessions cannot trust new devices or change this protection.
  Keep another trusted session or a verified phone available for management.
- Verify API and MCP checks, restrictive RLS, and the chained PostgREST
  guard with the exact deployed candidate. An app approval only authorizes
  the verified Supabase user and session. Supabase itself continues to
  control native Auth endpoints and account management.
- Staging only. A production rollout requires its own review and explicit
  approval, including delivery eligibility, old clients and live channels.

## Isolated Supabase verification

An isolated build can exercise the additional check without connecting to
shared staging. It requires an independently approved Supabase test project.
The build does not create a project, change provider settings or deploy code.

1. Use a clean local checkout with no production or shared staging credentials.
   Prepare the reviewed database baseline, including the existing PostgREST
   request guard, before applying the delivery budget and hosted verification
   migrations. Keep the guard checks intact. Install the signed SMS hook and
   service-only verification function in that project using separate secrets.
   Use a test user with a verified email and an independent sign-in method.
2. Set `KOVA_ISOLATED_AUTH_PROJECT_REF` to that project's 20-character ref.
   Use its exact HTTPS Supabase origin without a trailing slash for both
   `SUPABASE_URL` and `VITE_SUPABASE_URL`. Set `SUPABASE_PUBLISHABLE_KEY`
   and `VITE_SUPABASE_PUBLISHABLE_KEY` to the same project publishable key.
   Set `KOVA_AUTH_MODE` and `VITE_KOVA_AUTH_MODE` to `supabase`. Leave
   `VITE_KOVA_AUTH_ORIGIN` unset and leave standalone phone login off.
3. For phone association, configure real project-specific CAPTCHA protection
   first. Set `VITE_KOVA_HOSTED_CAPTCHA_SITE_KEY` and explicitly opt in with
   `VITE_KOVA_STAGING_PHONE_ASSOCIATION=true`. This existing flag controls
   linking a verified phone. It does not select the backend.
4. Build locally with `KOVA_BROWSER_PREVIEW=node npm exec --offline -- vite build --mode auth-isolated`.
   Use the same isolated URL, publishable key and auth mode at runtime.
   Supply the matching service role key only to the server at runtime.
   Keep the Node preview on loopback. Verify the browser, API and MCP all
   use that project. A different runtime origin must stop verification.
5. Follow the enrollment, challenge, denial and replay checks above. Review
   delivery evidence separately from successful sign-in. Discard the local
   build after testing. Never promote this build to a shared environment.
