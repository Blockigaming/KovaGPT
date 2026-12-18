# Requested Connections verification — December 18, 2026

This records the owner's exact **27 named connections** from the December 18 request. It supplements the existing 37-entry master catalog; it does not remove any previously approved provider.

## Evidence levels

All 27 have an implementation path in this branch. Local fixture tests verify request construction, response handling, account binding, denied access, and the directory controls. They do **not** prove that an individual provider is configured on the production deployment, that the owner granted access, or that a real provider read succeeded.

Provider acceptance requires a successful read through KovaGPT against a known authorized item, the expected account identity, and an observable result. Expiration, denied permissions, and disconnect checks should use dedicated test grants so the owner's ongoing connections are not disrupted. Write operations require their own reviewed action and provider permission.

The authenticated administrator endpoint `/api/admin/diagnostics` returns each connector's deployment state and missing setting names without secret values. `/api/integrations/accounts` returns configured shared providers and linked-account status. Google and GitHub use their dedicated lifecycle and status endpoints. A configured provider or a visible Connect button is not a successful live read.

## Exact acceptance matrix

Every live-acceptance entry below is **pending evidence in this verification record**. Existing credentials or historic verification may exist; this document does not infer their current state.

| Connection                 | Implemented path                                                    | Local coverage                                                                                       | Required real acceptance                                                                                                                                                       |
| -------------------------- | ------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Gmail                      | Dedicated Google OAuth and selected-account tools                   | Google scopes, callback, multiaccount, read isolation and write-security tests                       | Authorize Gmail read scope; read a known message from the selected account. Draft/send need a separately reviewed action.                                                      |
| Google Drive               | Dedicated Google OAuth and selected-account tools                   | Google scopes, multiaccount isolation; directory folder permission flow                              | Read a known permitted file and reject an unshared file. Folder creation needs reviewed per-file write consent.                                                                |
| Google Calendar            | Dedicated Google OAuth and selected-account tools                   | Google scope isolation and write-security tests                                                      | Read a known event from the selected account; review and create a labeled test event if write acceptance is authorized.                                                        |
| GitHub                     | Dedicated OAuth/App installations and repository grants             | GitHub connector, chat read, management failure and token-renewal tests                              | Read a known repository/issue through the granted installation; verify the selected repository boundary.                                                                       |
| Notion                     | Shared OAuth; optional internal integration bound to one page       | Shared reads and isolation; page-bound token and denied-page tests                                   | Read a shared known page; verify that an unshared page is inaccessible.                                                                                                        |
| Slack                      | Shared OAuth with the connected user's search grant                 | Shared reads, user-token selection, app-error handling and permission tests                          | Find a known permitted message; verify channel membership limits. Message writes need separate consent/review.                                                                 |
| Outlook                    | Microsoft OAuth `Mail.Read` service grant                           | Shared read, binding, renewal and permissions tests                                                  | Read a known message in the linked Microsoft mailbox. Draft/send acceptance is separate.                                                                                       |
| Outlook Calendar           | Microsoft OAuth calendar grant                                      | Prefix search, bounded fallback, result minimization and isolation tests                             | Find a known event in the default calendar; verify the declared recurring-event limitation.                                                                                    |
| Microsoft Teams            | Microsoft OAuth; joined teams and separate message-search grant     | Joined-team and message scope isolation; bounded result tests                                        | Verify a joined team and, after separate `Chat.Read` consent, a permitted message. Requires work/school account.                                                               |
| OneDrive                   | Microsoft OAuth file grant                                          | File search and bounded root fallback, permission and isolation tests                                | Find a known file in the linked drive; verify no cross-account access.                                                                                                         |
| Linear                     | Shared OAuth read grant                                             | Issue search, renewal, scope and reviewed-write tests                                                | Find a known issue in the authorized organization. Issue creation needs its own grant/review.                                                                                  |
| Android Health Connect     | Android native health bridge                                        | Native bridge UI fixture and owner/permission-reset behavior                                         | On a supported Android device, grant selected health permissions, compare a known metric, revoke permission and confirm clearing. Web desktop cannot supply this device proof. |
| Apple Health               | iOS HealthKit bridge; local export import                           | Native bridge UI fixture, export parsing and owner isolation                                         | On an iPhone, grant selected HealthKit permissions and compare a known metric; verify connection reset. Local XML/ZIP import is a distinct supported path.                     |
| eToro                      | Account-bound application and user API keys                         | Aggregate portfolio request/response and key-binding tests                                           | Link an eligible real account; compare portfolio value, cash balance and unrealized P&L to its provider view.                                                                  |
| Excalidraw                 | Local scene attachment and editable scene export                    | Scene schema/field filtering; browser drawing and download                                           | Import a valid scene, export drawn strokes, and open the export in Excalidraw to confirm editability. No cloud account authorization is used.                                  |
| Granola                    | Dedicated personal API key                                          | Bounded note-title/date search and key binding                                                       | Find a known recent permitted note. Search is limited to the first page of 25 visible notes.                                                                                   |
| HyperFrames by HeyGen      | Restricted HeyGen API key                                           | Render metadata and status parsing; signed-link exclusion                                            | Read a known render title/status with `hyperframes:read`; verify a revoked test key fails. Rendering needs additional scope and may consume credits.                           |
| Interactive Brokers (IBKR) | Flex token bound to an Activity Flex query                          | Numeric report/reference validation, asynchronous report and expired-token tests                     | Generate the selected XML report and compare symbol, currency and quantity for an authorized open position.                                                                    |
| Meltwater                  | API key                                                             | Saved-search metadata and bounded-result tests                                                       | Find the title of a known saved media search accessible to the key.                                                                                                            |
| Mixpanel                   | Service-account key bound to region, project and optional Data View | Region/project binding, mismatched-record filtering and aggregate results                            | Find a known cohort and compare its aggregate count in the configured project/Data View.                                                                                       |
| Oura                       | Shared OAuth plus dedicated health-account reads                    | Scope probing, pagination, minimized analytics and owner isolation                                   | Consent to selected categories; compare a known daily value and verify the dashboard refresh through Kova.                                                                     |
| Plaid                      | Plaid Link and dedicated finance account store                      | Link session, webhook signature, response validation, owner isolation and pending-transactions tests | Complete an authorized Link flow in the intended environment; read known account balances. Production acceptance requires production credentials and an eligible institution.  |
| SharePoint                 | Microsoft OAuth site-read grant                                     | Fixed-endpoint service request and account-scope tests                                               | Find a known accessible site using a work/school account with required consent.                                                                                                |
| Tana                       | PKCE OAuth and hosted Streamable HTTP MCP                           | Resource binding, initialized MCP session and allowed search-tool tests                              | Authorize the intended workspace; find a known private item through `searchItems`.                                                                                             |
| Vercel                     | API key bound to one Vercel team                                    | Team binding, query injection rejection and deployment result tests                                  | Find a known deployment name/status in the linked team.                                                                                                                        |
| Webull                     | Signed OpenAPI credentials bound to explicit environment            | Signed account-list request, environment and field-minimization tests                                | Read permitted account types in the chosen sandbox/production environment using an eligible app and required access token.                                                     |
| Wix                        | Headless project client ID and secret                               | Client-credentials exchange, project binding and selected profile fields                             | Compare the project's business name and locale with the linked Wix project.                                                                                                    |

## Changes in this PR

- Submission type cards retain a 16px card radius. The generic action-button pill rule no longer overrides their card shape.
- Submission descriptions wrap naturally and card height grows with the text.
- The Build for KovaGPT panel retains its rounded background and has no outer border.

These changes are in `src/styles/spec400-plugins.css`; they preserve existing keyboard focus outlines on interactive controls.

## Local checks completed

**294 tests passed, zero failed** in these two batches:

1. 148 tests covering `connector-deployment-readiness`, `connected-provider-reads`, `new-connector-adapters`, `connected-tool-isolation`, `connector-permissions`, `plugin-status-feedback`, and `connectors-governance`.
2. 146 tests covering Google multiaccount/status/scopes/callback/write security; GitHub connector/chat/management/renewal; Health provider reads and finance/health owner isolation; Apple Health export; Plaid live-flow protocol fixtures, Link sessions and requests; and Excalidraw scene import/export.

All provider traffic in these tests is isolated or mocked. The filename `plaid-live-flow.test.mjs` refers to protocol-path coverage and does not mean that it contacted a live bank.

**38 Chromium browser fixture checks passed, zero failed:** 28 in `spec400-plugins.spec.ts` and 10 in `finance-health-connections.spec.ts`. They include every catalog connector's overview and permissions page, phone layout, the submission wizard, drawing download, selected-account searches, provider consent controls, native Apple/Android bridge state, Oura refresh, and Plaid account-switch isolation. The native bridge and provider responses are fixtures; these checks are not physical-device or real-account acceptance.

## Current staging observations

On December 18, the parent task's browser inspection opened Connections at the existing `ca-kovagpt-staging.happyocean-f22e668f.eastus.azurecontainerapps.io` deployment. Subsequent read-only `/api/version` and `/api/health` responses identified commit `052a9bac63c4e77dc2e3744c5a666184f060fc59`, built at `2026-12-18T19:12:36.252Z`, with environment `staging`. **That deployment is not the PR 841 candidate.** These observations therefore identify live verification work; they do not certify or reject the candidate code.

| Surface                                                          | Observed state                   |
| ---------------------------------------------------------------- | -------------------------------- |
| Google connections                                               | Status unavailable after refresh |
| Outlook, Outlook Calendar, Microsoft Teams, OneDrive, SharePoint | Reconnect required               |
| GitHub, Slack, Linear, Oura, Tana                                | Coming soon                      |
| Signed-in plan                                                   | Free                             |
| Direct navigation to `/api/admin/diagnostics`                    | HTTP 401                         |

Source inspection explains the limits of those observations:

- Direct API navigation does not add the application's authorization headers. The diagnostic route requires a valid authenticated caller and the administrator allowlist. A 401 from plain navigation does not establish a defect in the diagnostic handler.
- Google status reads account metadata through the database RPC. Missing deployment settings, authentication or protection failures, an unavailable RPC, and rejected response data all prevent a successful status read. The visible unavailable state does not isolate which condition occurred, and status alone does not contact Gmail, Calendar or Drive.
- Shared Microsoft accounts attempt bounded renewal of expiring connected grants. A reconnect state can require new provider consent; it must not be changed to Connected without a valid grant and read.
- Tana's built-in hosted client metadata is scoped to `https://kovagpt.com`. A staging origin requires its own registered Tana client and callback. Production behavior cannot be inferred from the staging Coming soon label.

### Read-only database findings

The rehearsal project `oztdrjtdglkizlewnulh` has the original nine-column Google token table with zero rows, but neither public Google lifecycle RPC nor the five corresponding lifecycle relations. Its required named auth/deletion/preferences dependencies are present. The production project `mfbycmbjygcfkrsuepxf` has both public Google RPCs, with service-role execution allowed and anonymous execution denied. No database changes were made.

This identifies a rehearsal setup gap, not the cause of the staging error: Google server calls use the active revision's server `SUPABASE_URL`, independently of the compiled browser destination. The exact server binding and failure phase still require observation. In the current code, missing configuration returns an unavailable state without calling the RPC; an RPC failure is a separate catch path. The canonical Google forward migration and production operator remain unchanged, and their target/history guards must be preserved.

Real-deployment results must be recorded with the deployed commit, browser/device, environment, authorized account, and observed result before the pending acceptance entries are closed.
