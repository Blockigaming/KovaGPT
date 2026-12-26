# Hosted authentication methods: release gates

This change does not switch authentication authority, change account security
settings, or introduce phone-number authentication. Existing password, email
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
