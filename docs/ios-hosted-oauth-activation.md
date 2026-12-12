# Hosted Google and GitHub sign-in in the iOS app

The iOS release uses the existing Supabase Auth authority for Google and GitHub.
Native sign-in opens `ASWebAuthenticationSession`; the provider login page never
loads inside KovaGPT's `WKWebView`. Browser sign-in keeps its existing web redirects.
This implementation does not activate a provider or change live project settings.

## Configuration required before device acceptance

1. Enable the intended Google and GitHub providers in the deployed Supabase project.
   Their provider-console callback remains the Supabase Auth callback, not the
   app's custom URL scheme.
2. In that project's Auth URL Configuration, add the narrow mobile callback allowlist
   pattern below. The backslash escapes the literal question mark in Supabase's glob
   syntax. Only the random state value varies:

   ```text
   kovagpt-native://oauth/callback\?state=*
   ```

3. Preserve the existing website `SITE_URL` and web callback entries. A disallowed
   `redirectTo` can fall back to the website, which cannot finish this native flow.
4. Build the iOS target with the existing `kovagpt-native` URL scheme registration.
   The native bridge pins the authority to
   `https://mfbycmbjygcfkrsuepxf.supabase.co`. Browser configuration must refer to
   that same project. Changing the trusted Debug website origin does not change
   this identity authority pin.
5. Exercise the signed build on a device or simulator with the actual configured
   providers. Local fixtures and an unsigned build are not evidence that the
   live provider configuration or redirect allowlist has been accepted.

Supabase documents custom mobile redirects, its allowlist fallback, and escaped
glob characters in [Redirect URLs](https://supabase.com/docs/guides/auth/redirect-urls)
and [Native Mobile Deep Linking](https://supabase.com/docs/guides/auth/native-mobile-deep-linking).

## Request and callback binding

`src/lib/hosted-native-oauth.ts` creates an isolated Supabase client for each attempt.
It uses PKCE, `persistSession: false`, `autoRefreshToken: false`, and
`detectSessionInUrl: false`, with a unique storage key. The code verifier and any
unaccepted session remain in that client's memory. No verifier is sent through
the native bridge or saved into the shared browser session.

The requested callback is exactly
`kovagpt-native://oauth/callback?state=<64 lowercase hexadecimal characters>`.
The helper calls `signInWithOAuth` with `skipBrowserRedirect: true`. It keeps the
installed SDK's returned flow ID in memory and passes it explicitly to
`exchangeCodeForSession`; experimental flow-ID callback parameters are disabled.
Supabase's [PKCE flow documentation](https://supabase.com/docs/guides/auth/sessions/pkce-flow)
describes the one-use code and verifier exchange.

The browser sends `kovaHostedOAuth` a request containing its UUID, provider,
authorize URL, and exact callback URL. Swift validates the pinned Supabase
authority, the authorize path, the provider, the exact redirect, and an S256 PKCE
challenge. It accepts only Google or GitHub, and only a trusted main-frame request
from the active unlocked app document. The system session expires after 120 seconds.

The reply contains a validated code callback or a cancellation status. Both Swift
and JavaScript reject another endpoint, incorrect state, duplicate parameters,
token fragments, and a code combined with an error. Provider failures represented
as unsupported fragments produce a generic sign-in error. Provider-supplied error
descriptions are never displayed as trusted app text.

## Session acceptance and cancellation

After exchanging the code in its isolated client, the helper verifies the hosted
user and JWT claims, including the exact issuer, authenticated audience and role,
owner, expiry, session identifier, assurance level, and requested provider identity.
It rejects deleted or banned users when returned by the provider. The existing
hosted auth provider continues to enforce application access and MFA.

`adoptLegacyAuthSession` fences the actual shared-storage write against the
captured signed-out state, auth authority, owner, token, and AbortSignal. A newer
login cannot be overwritten by a delayed native result. Dialog close, page exit,
account change, mode change, cancellation, and timeout terminate the pending
attempt. Synchronous submit guards prevent repeated taps; cleanup from an older
attempt cannot release a newer attempt's guard.

Only accepted Supabase tokens enter the application's existing hosted session.
An issued session that fails acceptance is revoked on a best-effort basis using
its own access token and local scope. This cleanup cannot sign out another
browser account or other devices. Existing hosted MFA remains required before
authenticated application data is exposed.

## Acceptance evidence

The focused browser and UI fixtures exercise both providers, isolated PKCE
configuration, exact callback and authorize validation, existing sessions,
authority changes, duplicate taps, cancellation, late callbacks, and safe retry.
The native policy tests exercise the same URL contract and lifetime. Retain live
device evidence for Google and GitHub success, provider cancellation, an existing
MFA account, closing and reopening sign-in, and switching accounts while a result
is delayed. Do not record authorization codes, verifiers, or session tokens in
release evidence.
