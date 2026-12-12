# Native Apple authentication activation

Native Sign in with Apple uses the application's existing **Supabase Auth authority**.
It does not enable owned authentication, replace the production session provider, or change the
existing account deletion and recovery policy. The staging and production guards continue to force
Supabase mode, as required by [the current deployment contract](azure/MIGRATION.md) and
[the staging policy](azure-staging-deployment.md).

The implementation is disabled by default. Source tests do not establish an enabled Apple
Developer configuration, a deployed migration, or successful authorization on a real device.

## Required configuration

| Setting                               | Requirement                                                                                                              |
| ------------------------------------- | ------------------------------------------------------------------------------------------------------------------------ |
| Supabase Apple provider               | Enabled for the same Supabase project used by the browser; native client ID includes the exact App ID `com.kovagpt.chat` |
| `SUPABASE_URL`                        | Exact HTTPS origin of that Supabase project                                                                              |
| `SUPABASE_PUBLISHABLE_KEY`            | Browser-safe key for that same project                                                                                   |
| `SUPABASE_SERVICE_ROLE_KEY`           | Existing server-only key for guarded persistence and cleanup                                                             |
| `KOVA_APPLE_PUBLIC_ORIGIN`            | Exact HTTPS application origin, without a path or trailing slash                                                         |
| `KOVA_APPLE_AUTH_ENABLED`             | Explicitly `true` only after migration, provider and device acceptance                                                   |
| `KOVA_APPLE_TEAM_ID`                  | Ten-character Apple developer team identifier                                                                            |
| `KOVA_APPLE_KEY_ID`                   | Ten-character Sign in with Apple key identifier                                                                          |
| `KOVA_APPLE_PRIVATE_KEY_PEM`          | Server-only P-256 signing key; never a browser build variable                                                            |
| `CONNECTOR_ENCRYPTION_KEY`            | Existing 32-byte base64 server encryption key; Apple envelopes use a separate derived key and authenticated purpose      |
| `KOVA_APPLE_REVOCATION_WORKER_SECRET` | Dedicated random worker bearer secret of at least 32 characters                                                          |

Apply `20261211183000_kova_hosted_apple_auth.sql` through the existing guarded migration process.
Configure the App ID and Sign in with Apple entitlement with Apple. The endpoint reports available
only when server configuration is valid, the active authority is Supabase, that project's public
Auth settings reports Apple enabled, and the database reports its required retention and identity
guards installed. The readiness check does not perform a provider sign-in.

No owned-auth encryption key, owned session cookie, owned lifecycle flag or auth cutover is required.
Do not weaken the existing production and staging authentication guards to enable this feature.

## Browser, native and server protocol

`GET /api/auth/apple/options` returns `{ "available": boolean }`.
`POST` to that route accepts an empty JSON object and creates a five-minute durable challenge.
It sets an HttpOnly, Secure, host-only, SameSite=Strict browser-binding cookie.

The returned `nonce` is SHA-256 of a random raw nonce. The native authorization request sends the
returned value **unchanged**, and binds its state to the returned challenge. Only the server retains
the raw nonce, encrypted. This matches Supabase's native ID-token protocol: Apple receives the
hashed nonce, while Supabase receives the raw nonce.

`POST /api/auth/apple/verify` accepts the challenge, identity token, authorization code and an optional
bounded display name. The server consumes the challenge only when its issuing browser cookie
matches. It verifies Apple's signature, issuer, audience, time window and nonce, exchanges the
single-use authorization code at Apple's pinned endpoint, and verifies the exchanged identity.
It durably stages the encrypted Apple refresh credential before requesting a hosted session.

The server calls Supabase's supported `signInWithIdToken` method with the verified native ID token
and the decrypted raw nonce. It then validates the hosted user, signature-verified claims, exact
Apple subject, account identity, expiry and ban state. Final persistence rechecks the account
against deletion fences and binds the staged credential to the exact hosted Apple identity.
Only then may the response contain:

`{ authProvider: "supabase", session: { access_token, refresh_token, expires_in, expires_at, token_type, user }, mfaRequired }`

The browser adopts the returned session through its existing hosted Supabase auth client.
These are Supabase session tokens; Apple refresh tokens and other provider credentials are never
returned. Responses prohibit caching. A supplied authenticated bearer is rejected, and the browser
checks for an existing or changed session before starting and before adopting the result.

## Account identity, MFA and failed attempts

An existing Apple subject resolves only its exact hosted Apple identity. A new subject cannot claim
an established account by matching its email. Supabase ordinarily links matching verified emails
automatically, so the migration also installs an atomic identity-insertion guard. A new Apple
identity requires a freshly inserted Apple principal in the same database transaction, a staged
server-verified grant, and no existing identity. A preliminary collision check alone would leave
a race; this database guard covers that race and direct hosted token requests.

Returning Apple login also requires an unexpired staged grant, so bypassing the application route
cannot omit the revocable Apple credential. Existing account bans, deletion fences and immutable
legacy retirement markers remain enforced.

An Apple credential establishes only Supabase's ordinary first-factor assurance. If the hosted
account has a verified second factor, `mfaRequired` is true and the existing `ClerkSafe` provider
holds application authority unresolved until `MfaChallengeDialog` completes Supabase verification.
Existing API and database MFA enforcement remains in force. There is no separate Apple MFA store,
recovery-code system or AAL2 issuer.

Any rejection after a hosted session is minted attempts to revoke only that new session, using
the provider's local-session scope. The response contains no session credentials on failure.
A failed or ambiguous database reply never authorizes deletion of a user. If final retention
already committed, rejecting the challenge does not revoke that committed Apple grant.

## Deletion and durable token revocation

Retained Apple credentials reference the exact hosted identity and user. The existing hosted
account deletion cascade moves each encrypted Apple refresh credential into a private revocation
outbox before removing its identity. The outbox retains the Apple subject and retry timestamps
alongside ciphertext so it can serialize revocation with later sign-in. It survives user deletion
and contains no email, display name or plaintext token. Successful Apple revocation acknowledgement removes the encrypted
credential; failures retain it with backoff for retry.

The existing account-deletion worker drains a small batch after its ordinary work. A separately
authenticated scheduler can call `POST /api/internal/apple-revocations` with the dedicated bearer
secret, an empty body and no query parameters. Configure and monitor this retry path before
activation. Provider downtime does not reverse an already committed account deletion.
Retain the encryption key until queued revocations have been acknowledged.

Staged credentials also survive a process crash or an ambiguous hosted login response. Expired,
unfinished stages enter the revocation queue. Failed attempts superseded by a newer retained
credential cannot revoke that newer grant. Subject-bound locking prevents final login from racing
a leased revocation; account-deletion revocations still require acknowledgement before that
subject can create another account.

## Acceptance

The deterministic suites cover native credential verification, browser binding and replay,
hashed/raw nonce agreement, hosted session validation, MFA classification, collision rejection,
encrypted persistence, incomplete and ambiguous responses, database privileges, identity guards,
deletion cascades and revocation leases. They use generated keys and mocked provider boundaries.
They do not make live Apple or Supabase authorization claims.

Before distribution, exercise real-device sign-in with normal email and Hide My Email, returning
authorization, cancellation, an email collision, an existing MFA account, a banned account, a revoked
Apple grant and account deletion. Verify that a failed first-factor login cannot expose private data,
that account recovery follows the existing policy, and that the revocation worker acknowledges the
final deleted account's credential.

## Primary references

- [Supabase native Apple sign-in](https://supabase.com/docs/guides/auth/social-sign-in/auth-apple)
- [Supabase native ID token nonce contract](https://supabase.com/docs/reference/swift/v3/auth-signinwithidtoken)
- [Supabase automatic identity linking](https://supabase.com/docs/guides/auth/identities)
- [Supabase MFA assurance and enforcement](https://supabase.com/docs/guides/auth/auth-mfa)
- [Apple token revocation](https://developer.apple.com/documentation/signinwithapplerestapi/revoke-tokens)
- [Apple account deletion and token revocation](https://developer.apple.com/documentation/technotes/tn3194-handling-account-deletions-and-revoking-tokens-for-sign-in-with-apple)
