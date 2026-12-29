# KovaGPT connector master list

The Connections directory includes the 30 originally requested services and eight additional services. Health includes Oura, Apple Health, and Android Health Connect. Outlook Mail uses `outlook`.

Canonical metadata: `src/lib/connector-master-list.mjs`. The legacy service directory remains available for compatibility, but does not expand the approved master scope.

| Connector                                     | ID                       | Delivery                                        |
| --------------------------------------------- | ------------------------ | ----------------------------------------------- |
| Box                                           | `box`                    | Apps                                            |
| Calendly                                      | `calendly`               | Apps                                            |
| Canva                                         | `canva`                  | Apps                                            |
| eToro                                         | `etoro`                  | Apps                                            |
| Excalidraw                                    | `excalidraw`             | Apps                                            |
| Figma                                         | `figma`                  | Apps                                            |
| Gamma                                         | `gamma`                  | Apps                                            |
| GitHub                                        | `github`                 | Apps                                            |
| Gmail                                         | `gmail`                  | Apps                                            |
| Google Calendar                               | `google-calendar`        | Apps                                            |
| Google Cloud BigQuery                         | `google-bigquery`        | Apps                                            |
| Google Docs                                   | `google-docs`            | Apps via an authorized Drive account            |
| Google Drive                                  | `google-drive`           | Apps                                            |
| HyperFrames by HeyGen                         | `hyperframes-heygen`     | Apps                                            |
| Interactive Brokers (IBKR)                    | `interactive-brokers`    | Apps                                            |
| Linear                                        | `linear`                 | Apps                                            |
| Meltwater                                     | `meltwater`              | Apps                                            |
| Microsoft Teams                               | `ms-teams`               | Apps                                            |
| Mixpanel                                      | `mixpanel`               | Apps                                            |
| Notion                                        | `notion`                 | Apps                                            |
| OneDrive                                      | `onedrive`               | Apps                                            |
| Outlook Mail                                  | `outlook`                | Apps                                            |
| Outlook Calendar                              | `outlook-calendar`       | Apps                                            |
| Salesforce                                    | `salesforce`             | Apps                                            |
| S&P Global                                    | `sp-global`              | Apps                                            |
| SharePoint                                    | `sharepoint`             | Apps                                            |
| Stripe                                        | `stripe`                 | Apps                                            |
| Vercel                                        | `vercel`                 | Apps                                            |
| Webull                                        | `webull`                 | Apps                                            |
| Wix                                           | `wix`                    | Apps                                            |
| Custom MCP connectors (bring your own server) | `custom-mcp`             | Apps                                            |
| Granola                                       | `granola`                | Apps                                            |
| Tana                                          | `tana`                   | Apps                                            |
| Slack                                         | `slack`                  | Apps                                            |
| Plaid                                         | `plaid`                  | Finances; production/security approval required |
| Oura                                          | `oura`                   | Health; eligible developer accounts required    |
| Apple Health                                  | `apple-health`           | iOS companion, signing and device consent       |
| Android Health Connect                        | `android-health-connect` | Android companion, signing and device consent   |

A catalog entry alone never enables OAuth, provider calls, account access, trading, payments, or billing. Production configuration, provider eligibility, a working adapter, explicit account consent, token refresh and an end-to-end read must be verified before a connector is called live. New entries have no invented permission contracts. Generic local icons are used when verified brand assets are unavailable.

| Rollout dependency                                    | Providers                                                                                                                                                              |
| ----------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Dedicated Google flows                                | Gmail, Google Drive, Google Docs, Google Calendar                                                                                                                      |
| Work-app reads with provider setup and consent        | Box, Calendly, Canva, Figma, Gamma, GitHub, BigQuery, Linear, Microsoft Teams, Notion, OneDrive, Outlook Mail, Outlook Calendar, Salesforce, SharePoint, Slack, Stripe |
| User credential and provider acceptance               | eToro, Granola, HyperFrames by HeyGen, Meltwater, Mixpanel, Vercel                                                                                                     |
| Finance or health setup and consent                   | Plaid, Oura                                                                                                                                                            |
| Diagram file exchange                                 | Excalidraw                                                                                                                                                             |
| Dedicated account credentials and provider acceptance | Interactive Brokers, S&P Global, Webull, Wix                                                                                                                           |
| Hosted OAuth client and workspace consent             | Tana                                                                                                                                                                   |
| Approved server configuration and user bearer token   | Custom MCP connectors                                                                                                                                                  |
| Signing, distribution and on-device acceptance        | Apple Health, Android Health Connect                                                                                                                                   |

For the current work-app operations and acceptance checks, see [Work app connections](work-apps.md). Each operation needs its own permission verification. A read test verifies the tested read only. Availability of a provider write scope does not by itself implement or verify a Kova write operation.

On a deployment of this PR, the existing authenticated administrator endpoint `GET /api/admin/diagnostics` reports the 38 connector IDs and their deployment setup state. For blocked web connectors it lists server setting names to check. It does not return setting values, linked account data, provider responses, or proof of consent. Check the report on the intended public host so callback-origin and Tana public-client checks use that host. For web connectors marked ready for account verification, use a dedicated test account to confirm the supported operations, denial and revocation. Verify the file exchange and both native companions separately.

Custom MCP connects deployment-approved HTTPS servers using user-supplied bearer credentials. Each registration identifies a reviewed read tool and can also identify an optional reviewed write tool. Changing an endpoint or tool requires linking the relevant permission again. See [Custom MCP acceptance](work-apps.md#custom-mcp-acceptance).

The existing launch review preview still covers its original 12 providers. The production Apps directory uses the complete master catalog. Bank and health entries point out their dedicated setup requirements; adding them does not create a web OAuth flow.

### Microsoft account reads

Microsoft services share an account. Each operation requires its own grant. Kova recognizes known [Microsoft Graph permission names](https://learn.microsoft.com/en-us/entra/identity-platform/v2-oauth2-auth-code-flow) in short, URI and percent-encoded URI forms. Reconnecting a service requests the selected account's supported existing grants alongside the new permission. Confirm that the returned token still covers each intended service. Verify these operations on the target deployment with an authorized test account before describing them as live.

- [Outlook Calendar](https://learn.microsoft.com/en-us/graph/api/calendar-list-calendarview?view=graph-rest-1.0) requires `Calendars.Read` or `Calendars.ReadWrite`. Use `upcoming` for the next seven days or enter a range such as `range:2026-11-01T00:00:00-04:00/2026-11-02T00:00:00-05:00`. Include both time zone offsets and keep the range within 32 days. Agenda queries include recurring occurrences and skip cancelled events. They return up to ten titles, UTC times and links from the default calendar.
- Other calendar queries use a [subject prefix](https://learn.microsoft.com/en-us/graph/api/user-list-events?view=graph-rest-1.0) and can return series masters. When the provider rejects the prefix filter, Kova checks up to 50 events and returns only matching prefixes. Event creation requires separate review and `Calendars.ReadWrite`.
- [Outlook mail](https://learn.microsoft.com/en-us/graph/api/user-list-messages?view=graph-rest-1.0) searches across the mailbox by keyword. Use `inbox:recent` or `inbox:unread` to restrict the request to the inbox. Results include the display name, received time and message preview when available.
- [OneDrive](https://learn.microsoft.com/en-us/graph/api/driveitem-list-children?view=graph-rest-1.0) supports keyword search and `root:recent`. The latter lists recently modified files and folders at the drive's top level.
- [Teams](https://learn.microsoft.com/en-us/graph/api/user-list-joinedteams?view=graph-rest-1.0) and [SharePoint](https://learn.microsoft.com/en-us/graph/api/site-search?view=graph-rest-1.0) require a work or school account. Use `teams:joined` for a list of joined teams or search by name. [Teams message search](https://learn.microsoft.com/en-us/graph/api/resources/searchrequest?view=graph-rest-1.0) requires a separate `Chat.Read` grant.
