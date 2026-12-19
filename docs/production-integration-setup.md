# One-time restricted integration identity setup

This operator helper prepares the two dedicated accounts and two empty Projects
required by `production-integration-readonly.mjs`. It uses the existing Kova
production project, `mfbycmbjygcfkrsuepxf`. It creates no Supabase project, hosting
resource, schema, policy, administrator grant, subscription, or paid plan.

The helper is separate from the read-only verifier and from CI. It must not run
in application startup, a build, or the isolated database workflow. Preparing
and testing this file does not provision production or establish a passing live
integration result.

## Required operator context

Run only from the reviewed operator context that already resolves the existing
production secret references and the actual live server configuration. Do not
print those values, copy them into chat or browser UI, put them in source, or
create a credentials file. The operator must establish that
`KOVA_ADMIN_USER_IDS` is the value used by the live Kova server, rather than a
locally invented allowlist. When the captured live configuration has no effective
administrators, pass an explicit empty string for this helper input. An omitted
input is unknown and remains invalid. Do not add an administrator to enable this
test.

| Process input                          | Required binding                                                                                         |
| -------------------------------------- | -------------------------------------------------------------------------------------------------------- |
| `KOVA_PRODUCTION_INTEGRATION_BASE_URL` | `https://kovagpt.com`                                                                                    |
| `SUPABASE_URL`                         | `https://mfbycmbjygcfkrsuepxf.supabase.co`                                                               |
| `SUPABASE_PUBLISHABLE_KEY`             | Existing production publishable key                                                                      |
| `SUPABASE_SERVICE_ROLE_KEY`            | Existing production administrative secret reference, available only to this operator process             |
| `KOVA_ADMIN_USER_IDS`                  | Actual live server allowlist, up to 25 UUIDs; explicitly empty when the captured effective list is empty |
| `KOVA_EXPECTED_SHA`                    | Reviewed, already deployed 40-character commit SHA                                                       |

The helper accepts the existing legacy service-role JWT only when its decoded
role and project reference match production; opaque `sb_secret_` credentials
must authenticate successfully against the fixed production API. Parsing a JWT
is only a rejection check. The API remains responsible for authentication.

No administrative credential is passed to the verifier. Its input is a newly
constructed object containing the fixed origins, expected SHA, publishable key,
and the two user/project/session bindings. Database credentials, the service key,
and the administrator allowlist are excluded even when present in the operator
environment.

## Fixed identities and fixtures

| Label | Reserved Auth email                           | Empty Project name                |
| ----- | --------------------------------------------- | --------------------------------- |
| A     | `kova-readonly-integration-a@example.invalid` | `__kova_readonly_integration_A__` |
| B     | `kova-readonly-integration-b@example.invalid` | `__kova_readonly_integration_B__` |

Both identities receive server-controlled `app_metadata`:

```json
{
  "kova_integration_scope": "readonly-production-integration-v1",
  "kova_integration_label": "A"
}
```

The second account uses label `B`. The operator supplies, receives, and stores no
plaintext password. Current Supabase Auth may internally generate a random
password and retain its hash when the administrative creation request omits a
password; that private value is never returned to this helper. No invitation,
sign-in email, recovery email, or mail delivery API is called.

Before any mutation, the helper allocates four distinct UUIDs and compares both
user IDs with the actual live administrator allowlist. It then checks the
deployed SHA and readiness, lists Auth users with bounded pagination, and reads
only the exact reserved Project names or allocated Project IDs. Any existing
reserved email, exact scope marker, planned user ID, or fixture match stops the
operation. Existing accounts or Projects are never adopted or modified.

Auth absence requires a stable `x-total-count`, unique user IDs, complete pages,
and no more than 4,000 users across 20 pages. Missing totals, changing totals,
partial pages, excessive counts, or an unsuccessful request block all creation.
This bound deliberately fails closed instead of asserting absence from a partial
list. Returned user details remain in memory and are excluded from receipts.

## Exact direct mutation budget

The successful path performs eight POST requests:

| Count | Endpoint                       | Authority and purpose                                                                                                                                                                           |
| ----- | ------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 2     | `/auth/v1/admin/users`         | Existing administrative key creates only the two allocated IDs, with email confirmation, the ordinary `authenticated` role, and dedicated metadata. No password or privileged role is supplied. |
| 2     | `/auth/v1/admin/generate_link` | Existing administrative key generates a `recovery` token for the exact newly created account without sending email. The returned account must match. The action URL is never visited.           |
| 2     | `/auth/v1/verify`              | Publishable key exchanges each generated token hash using `type: "recovery"`. Access tokens remain in memory; refresh tokens are not persisted or used.                                         |
| 2     | `/rest/v1/projects`            | Publishable key plus that new user's authenticated JWT inserts its own fixed-name Project. Body fields are only `id`, `owner_id`, and `name`. There is no upsert or administrative insert.      |

These are direct HTTP operations, not a claim that only four internal database
rows change. Supabase Auth maintains its normal identities, sessions and audit
records. The existing `projects_add_owner_member` trigger creates an owner
membership for each Project. These intrinsic effects are part of creating the
two ordinary accounts and their Projects; no schema or RLS change is involved.

The recovery-link type is intentional. The official Auth implementation returns
`user_not_found` when that email no longer exists; magic-link generation can
instead turn into signup and create an additional account. On these already
confirmed users, recovery verification consumes the token and issues the normal
OTP session without setting or changing a password. No `/recover` mail-delivery
request or password-update request is made. If a new account disappears, setup
stops after the failed link request with no retry or compensating write.

Both sessions must pass the published verifier's issuer, user, authenticated
role, issuance, expiration, and one-hour lifetime checks. Before Project
creation, the helper reauthenticates each identity through `/auth/v1/user` and
requires the fixed `/api/admin/developer-billing?page=-1` probe to agree with the
captured live configuration. A populated allowlist must return `403` with
`error: "forbidden"`; an explicitly empty effective allowlist must return `503`
with the exact `error: "diagnostics_unavailable"`, recorded separately as
`administration_disabled`. The existing route checks administrator status first;
an administrator reaches invalid-page rejection before any business database
query. A generic or authentication-related 503, an unrelated 403, administrator
400, or disagreement with the observed configuration stops setup before Project
creation.

After both Project inserts, the helper invokes the reviewed read-only verifier
in process. Its 14 checks cover the exact deployed SHA, readiness, identities,
non-administrator denial, empty connector lists, owner reads, cross-user read
denial, and anonymous read denial. A failing verifier makes setup fail while
preserving the confirmed-created IDs. This is evidence about the deployed
production server; it does not run an undeployed candidate or provide hosted
Azure staging.

## Run and receipt

The dry run needs no credentials, makes no requests, and writes no files:

```sh
node scripts/release/provision-production-integration-once.mjs --dry-run
```

After this concrete helper and its existing-secret execution context have been
reviewed, the authorized one-time operator command is:

```sh
node scripts/release/provision-production-integration-once.mjs --execute
```

Execution first creates
`artifacts/release/production-integration-setup.jsonl` exclusively with mode
`0600`. An existing file blocks execution without network access. The file is an
append-only sequence of credential-free snapshots, synchronized before each
mutation and after each confirmed creation. It records only confirmed newly
created user/Project IDs, labels, phase, bounded mutation counters, safe status,
and the sanitized verifier result. It never includes emails, keys, user/session
tokens, token hashes, magic links, response bodies, or the administrator list.
The final safe snapshot is also printed.

The script does not retry a mutation, delete partial state, change existing
records, or automatically rerun after an uncertain response. If an operation
times out after the server may have accepted it, its ID is not falsely reported
as confirmed. The last durable phase identifies the uncertain step; a read-only
inspection of the reserved identities/fixture names must establish what exists.
Do not remove the receipt and rerun blindly. A surviving dedicated identity or
fixture blocks a later attempt, even with a new receipt location.

Failure to persist a receipt stops further mutation. If storage fails after a
creation, the returned safe snapshot retains its confirmed ID for review. No
cleanup DELETE is issued against production. Test accounts and empty Projects
are intentionally retained for subsequent read-only checks. Existing sessions
expire under the production Auth lifetime; the helper does not change that
configuration or create a refresh-token store.

## Review and local validation

The focused transport tests exercise the real read-only verifier with mocked
HTTP responses. They verify the exact eight-request mutation set, ordinary
user authority on both Project inserts, all absence/allowlist gates, token
lifetime rejection, exact administrator denial, redaction, partial-failure
receipts, no mutation retry/rollback, and exclusive-file behavior. They do not
claim that production accounts or Projects have been created.

```sh
node --test tests/unit/provision-production-integration-once.test.mjs tests/unit/production-integration-readonly.test.mjs
```

Implementation references: `src/lib/administrator.server.ts`,
`src/routes/api/admin/developer-billing.ts`,
`supabase/migrations/20260712011732_d735f53a-21fb-4543-8ecb-456c04bade12.sql`,
and `supabase/migrations/20260914120000_project_owner_membership_integrity.sql`.

Official Auth references:

- [Admin createUser](https://supabase.com/docs/reference/javascript/auth-admin-createuser)
- [Admin generateLink](https://supabase.com/docs/reference/javascript/auth-admin-generatelink)
- [Verify token hash with verifyOtp](https://supabase.com/docs/reference/javascript/auth-verifyotp)
- [Admin listUsers](https://supabase.com/docs/reference/javascript/auth-admin-listusers)
- [AdminUserAttributes, including an explicit user ID](https://github.com/supabase/auth-js/blob/master/src/lib/types.ts)
- [Official Auth adminGenerateLink: recovery cannot create a missing user and generates a link without sending it](https://github.com/supabase/auth/blob/master/internal/api/mail.go)
- [Official Auth verifyPost/recoverVerify: verified recovery token issues an OTP session](https://github.com/supabase/auth/blob/master/internal/api/verify.go)
- [Official Auth user Recover: clears recovery and one-time tokens](https://github.com/supabase/auth/blob/master/internal/models/user.go)
- [Official Auth adminUserCreate: omitted passwords are handled internally](https://github.com/supabase/auth/blob/master/internal/api/admin.go)
