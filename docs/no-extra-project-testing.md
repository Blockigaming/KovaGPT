# Testing without another hosted Supabase project

Use the existing Kova production project `mfbycmbjygcfkrsuepxf` for the live product, including the native mobile application. Test database changes in disposable local Supabase instances. Run a separate, bounded read-only integration check against the already deployed production application using dedicated test users.

This approach does not create or upgrade a Supabase project. It does not change Fessy Observer (`lstehqnzfcjqtigwjjac`) or restore/delete the paused authentication rehearsal project. Existing Azure hosting, GitHub Actions, and production usage may still incur costs. A local database is not an Azure-accessible staging backend.

## What each check proves

| Check                                | Target and authority                                                                                            | Evidence                                                                                                                                 | Does not prove                                                                                                  |
| ------------------------------------ | --------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------- |
| Fresh database and upgrade rehearsal | Disposable local Supabase; local CLI credentials only                                                           | Migration application, captured-history upgrade checks, schema contract                                                                  | Production migration approval or hosted configuration                                                           |
| Two-user RLS mutation matrix         | The same local stack at `http://127.0.0.1:54321`                                                                | Owner reads; anonymous and unrelated-user read/update/delete denial across 14 tables; surviving fixtures; stack cleanup                  | Production CRUD, live billing, external provider behavior                                                       |
| Production read-only integration     | Exactly `https://kovagpt.com` and the existing Kova project; publishable key plus two short-lived user sessions | Exact deployed SHA, readiness, authenticated API reads, non-admin denial, owner/cross-user/anonymous reads of pre-existing test projects | An undeployed candidate backend, writes, migrations, generation, billing, or complete hosted staging acceptance |
| Existing Azure staging candidate     | An actually isolated hosted backend and its own credentials                                                     | Revision-specific candidate acceptance after an approved deployment                                                                      | Isolation if it is merely pointed at production                                                                 |

Keep these results separate. A passing production read-only report cannot replace a failed or missing isolated rehearsal, and it cannot mark an Azure candidate's authenticated CRUD gate as passed.

## Isolated local and CI workflow

The repository keeps its pinned Supabase CLI `2.111.0`. The current CLI v3 changes command targeting and flags; upgrading it is a separate reviewed change. The v2 help for `start`, `status`, and `stop` was checked when this workflow was added.

With a Docker-compatible runtime available:

```bash
npm ci --ignore-scripts --no-audit --no-fund
npm run release:db:isolated -- --with-rls
```

The existing `KovaGPT CI` isolated-database job now runs that command when database inputs change. Changes to the RLS script, fixture matrix, or Supabase configuration also trigger the job. Existing realistic-upgrade and schema checks remain required afterward.

The lifecycle starts the local stack, resets and dumps the local schema, then obtains credentials from captured `supabase status -o json` output. It does not print that credential response. The RLS adapter accepts only `http://127.0.0.1:54321` and the CLI's local demo JWT roles. Hosted deployment credentials are removed from the CLI child environment. Redirects are refused, and requests time out.

The matrix creates two local users, authenticates both through Auth `/user`, and inserts local fixtures, including synthetic subscription and scheduled-task rows. An invalid authenticated session is a failure, not evidence of RLS isolation. It never calls Stripe or an AI provider. Database fixtures are cleaned in reverse order; successful DELETE responses must be followed by privileged reads proving the rows and users are absent. The lifecycle always attempts `supabase stop --no-backup` after a successful start. `artifacts/release/isolated-rls.json` records whether the matrix passed and whether the stack and data volumes were removed; cleanup failure fails the job. The workflow uploads that report under an artifact named with the exact source SHA.

For an explanation without starting a stack or writing evidence:

```bash
npm run release:db:isolated -- --dry-run --with-rls
```

The existing hosted `release:rls:two-user` command remains an isolated-project-only mutation tool. It rejects the known Kova production project even when the operator forgets to provide `KOVA_PRODUCTION_SUPABASE_PROJECT_REF`. Do not run the mutating `authenticated-smoke.mjs` or the hosted RLS matrix against production.

## Production read-only integration

### Account and fixture prerequisites

Prepare and review two dedicated non-administrator test users in the existing Kova project. They must have confirmed email addresses, no connected providers, and no shared membership in each other's test project. Compare both new user UUIDs against the live application's `KOVA_ADMIN_USER_IDS` allowlist before execution; database roles and Auth metadata do not determine this application administrator permission. The verifier does not create accounts, edit metadata, create fixtures, sign in, refresh sessions, or clean up data.

An authorized account operator must set this **server-controlled `app_metadata`** field on both users:

```json
{
  "kova_integration_scope": "readonly-production-integration-v1"
}
```

User-editable `user_metadata` is not accepted. The marker designates a test account; it is not a new database role or a substitute for RLS. The verifier restricts its own requests to reads and independently probes `GET /api/admin/developer-billing?page=-1` for both identities. This existing route checks administrator authorization before pagination: a non-administrator outside a configured allowlist returns HTTP 403 with `error: "forbidden"`; an empty effective allowlist returns HTTP 503 with the exact `error: "diagnostics_unavailable"`, recorded distinctly as `administration_disabled`. An administrator returns HTTP 400 for the invalid page before any business database query. Only those two exact denial responses pass; generic 503, authentication failures, administrator access, suspended-account, and MFA-required responses fail. It does not use the diagnostics endpoint, whose administrator path consumes a rate-limit bucket.

Each test user must already own one empty, dedicated project with these exact names:

- User A: `__kova_readonly_integration_A__`
- User B: `__kova_readonly_integration_B__`

Record the reviewed user and project UUIDs in the protected execution environment. Use ordinary application project creation after account provisioning; do not apply a migration or give the staging app an admin key to manufacture fixtures. Keep the fixtures for later read-only runs. Missing users, missing markers, missing projects, unexpected connector accounts, or administrator access must block the run.

### Inputs

Provide values through a protected environment without placing session tokens in source, workflow output, command history, screenshots, or chat:

| Variable                                                                       | Requirement                                                  |
| ------------------------------------------------------------------------------ | ------------------------------------------------------------ |
| `KOVA_PRODUCTION_INTEGRATION_BASE_URL`                                         | Exactly `https://kovagpt.com`                                |
| `SUPABASE_URL`                                                                 | Exactly `https://mfbycmbjygcfkrsuepxf.supabase.co`           |
| `SUPABASE_PUBLISHABLE_KEY`                                                     | The existing project's `sb_publishable_…` key                |
| `KOVA_EXPECTED_SHA`                                                            | The reviewed 40-character SHA already deployed to production |
| `KOVA_INTEGRATION_USER_A_ID`, `KOVA_INTEGRATION_USER_B_ID`                     | The two reviewed, distinct user UUIDs                        |
| `KOVA_INTEGRATION_USER_A_PROJECT_ID`, `KOVA_INTEGRATION_USER_B_PROJECT_ID`     | The two reviewed, distinct fixture project UUIDs             |
| `KOVA_INTEGRATION_USER_A_ACCESS_TOKEN`, `KOVA_INTEGRATION_USER_B_ACCESS_TOKEN` | Fresh Supabase Auth access tokens for those exact users      |

The runner rejects service-role keys, secret keys, management tokens, database passwords, and database URLs in its known privileged environment inputs. It never needs those credentials. Tokens must have integer issued-at and expiry claims, more than 30 seconds remaining, and no more than one hour plus 60 seconds of clock skew in either remaining or total lifetime. Future issued-at times beyond that clock-skew allowance are rejected. JWT decoding is used only to reject malformed, expired, wrong-project, or privileged tokens; the Supabase Auth `/user` response must authenticate each identity and its server-owned metadata before application or row-level checks begin.

```bash
npm run release:integration:production:dry
npm run release:integration:production
```

The first command performs no network or file operations. The second makes a fixed set of 14 GET requests when successful. It forbids redirects and uses only the two pinned HTTPS origins. The fixed route set is `/api/version`, `/api/readyz`, `/api/admin/developer-billing?page=-1`, `/api/integrations/accounts` without renewal, Supabase Auth `/user`, and filtered reads of the two fixture projects. It does not send mutation requests, invoke RPCs, create sessions, or call provider endpoints. The report's `mutationRequests` count describes requests sent by this runner, not infrastructure logging or accounting performed internally by a service.

`artifacts/release/production-integration-readonly.json` contains bounded status evidence and the observed SHA. It does not record tokens, user IDs, project fixture IDs, emails, response bodies, or connector data. Every required probe must pass; failures exit nonzero and are never treated as skipped success.

Account provisioning and token availability are operational prerequisites. A source-level test using mocked responses is not evidence that these accounts exist or that production integration passed.

## Hosted Azure staging remains a distinct gate

The current Kova authenticated API helper requires `SUPABASE_SERVICE_ROLE_KEY` and constructs a privileged client for authenticated requests. Readiness also requires that key. Changing only the stage's Supabase URL to production would give candidate backend code production-wide authority. A dedicated test-user login does not restrict that server credential. Keep the production-ref rejection in `build-ghcr-staging-candidate.yml` and the existing isolated staging build/runtime checks.

A fully functional Azure candidate cannot safely reuse production through a configuration-only change under these constraints. A limited hosted preview could omit all production/provider credentials and serve only isolated UI fixtures, but it would not exercise production authentication or candidate backend behavior. Reusing production for a hosted read-only preview would instead need a separate audited runtime mode: no privileged credentials at startup, authoritative test-user checks, a fixed read-only server route set, a user-scoped Supabase client, and browser network controls preventing direct mutation paths. That mode is not implemented by this patch and would still exclude generation, CRUD, billing, and workers.

Full candidate backend acceptance requires either an actually isolated hosted database or a broader audited conversion of privileged backend operations to constrained per-user capabilities. Neither is implied by the no-extra-project testing workflow. Do not expose the CLI development stack to the internet, tunnel it into Azure as a production backend, change production RLS to accommodate testing, or weaken readiness to manufacture a green result.

The native application can continue using the same live Kova backend independently of this staging limitation. This testing change creates no separate mobile backend.

## References

- [Supabase local development workflow](https://supabase.com/docs/guides/local-development/cli-workflows): local stacks require development isolation and must not be exposed to external traffic.
- [Supabase database migrations](https://supabase.com/docs/guides/local-development/database-migrations): migrations and seed data can be rehearsed locally.
- [Supabase CLI v3 change](https://supabase.com/changelog/supabase-cli-v3): command-targeting defaults and hosted mutation confirmation changed in v3; this repository keeps its existing v2 pin.
