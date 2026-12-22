# Breached-password check

KovaGPT rejects a new password that appears in a known data breach, at sign-up
and on the password reset page. Supabase's built-in leaked-password protection
needs the Pro plan, so the check runs in KovaGPT's own code using the free
HaveIBeenPwned range API.

## How it works

1. The browser computes the SHA-1 hash of the password (`src/lib/breached-password.mjs`).
2. Only the first five hex characters of that hash are sent to
   `getPasswordBreachRange` (`src/lib/password-breach.functions.ts`). The password,
   the full hash and the email address never leave the browser.
3. The server asks `https://api.pwnedpasswords.com/range/<prefix>` with
   `Add-Padding: true` (fixed host, validated five-character hex prefix, 3 second
   timeout) and returns the public list of matching suffixes.
4. The browser compares its own suffix against that list. Zero-count padding
   rows never count as a match.

## Behavior

- A match blocks the sign-up or reset with a clear message; nothing is saved.
- The check **fails open**: a timeout, outage or unsupported browser returns
  `unknown` and the password is accepted, so HaveIBeenPwned availability never
  blocks account creation or recovery.
- The server function is deliberately unauthenticated (no account exists yet),
  sends `Cache-Control: private, no-store`, and logs nothing about the prefix.
- Sign-in with an existing password is never checked or blocked.

## Rollback

Revert the PR, or redeploy the previous container revision. No database,
secret or Supabase setting changes are involved.
