# PR 841 interface and Connections acceptance

Owner scope updated December 18, 2026. All changes belong to PR 841. A successful source or fixture check does not establish production deployment or a successful credentialed provider read.

## Required behavior

| Area                       | Acceptance                                                                                                                                                                                                                                                                                            |
| -------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Visualizations             | Preserve every entry in [the 340-name catalog](../visualization-catalog.md), its data requirements and 26 interaction capabilities. Native, prepared-data and declarative renderers must retain their stated boundaries. Generated charts use validated native controls and inert scene descriptions. |
| Response layout            | Rounded widget backgrounds have no thick outer border. Questions use compact spacing. Correct is green and Incorrect is red. Useful introductory prose normally precedes a widget; context may justify prose between or after widgets.                                                                |
| Activity                   | Actual tool/research/connection events appear while running. Their expandable summary remains above the completed answer and generated content. Failed or canceled operations must retain their real state.                                                                                           |
| Loading                    | The shell, colors, sidebar visibility and content placeholders match the destination. Public pages never briefly mount the private chat sidebar. Private destinations keep their own header, actions and content geometry while auth, code or data loads.                                             |
| Connections layout         | Submission cards use readable card corners and growing height. The Build for KovaGPT panel keeps its background without an outer border.                                                                                                                                                              |
| Library and Projects menus | Item menus contain exactly Preview, Rename, Use in chat, Copy link, Share and Delete. Permission-restricted actions remain disabled. Removed menu-only version/replacement screens are retired; storage history and authorization remain intact.                                                      |
| Use in chat                | Opens a fresh chat with a clean draft and the selected project or real file attachment. Saved files retain their owner and generation. Loading, removal, account changes and stale callbacks cannot attach a different file.                                                                          |
| File previews              | One click opens the existing in-app side preview, or a full viewport on small screens. CSV/TSV uses a table, text/log/code uses numbered inert lines, and images/drawings preserve aspect ratio. Extracted Office text is labeled accurately.                                                         |
| Drawings                   | Imported Excalidraw scenes retain supported native geometry and text in a bounded sanitized scene. Embedded files, links and application metadata are removed. The viewer identifies sanitized scenes and omitted elements.                                                                           |
| Automatic tools            | Composer attachment menus and resource shelves have no plugin picker. Ordinary requests select applicable authorized tools and connections. Ambiguous accounts/repositories require clarification; all existing permission, entitlement, usage and execution gates still apply.                       |

## Evidence included in the repository

- `tests/e2e/browser-file-preview-handoff.spec.ts` covers the Library menu, fresh CSV handoff, clean draft, exact-generation reads, table previews, text previews and removal of the manual plugin picker in both themes and all three inline-suite viewport sizes.
- `tests/e2e/workspace-item-actions.spec.ts` covers Project menus, preview, rename, Share, deletion confirmation, member restrictions and fresh project context.
- `tests/e2e/route-loading-continuity.spec.ts` and `connections-loading-continuity.spec.ts` hold real route/auth/data stages and compare the destination before and after readiness.
- `tests/e2e/activity-feed.spec.ts`, `inline-study-presentation.spec.ts` and `chart-workbench.spec.ts` cover the streamed activity summary, feedback presentation, chart state and exports.
- `tests/unit/file-preview.test.mjs`, `library-file-preview.test.mjs`, `excalidraw-scene.test.mjs`, `fresh-chat-handoff.test.mjs` and `fresh-chat-attachment.test.mjs` cover parsing, safe scene handling, source identity, aborts, downloads and one-shot handoffs.
- Connection and automatic-analysis tests exercise the actual route with isolated provider/runtime responses. They verify service selection, account ambiguity, permissions, data provenance, cancellation and unchanged quota behavior.

The inline workflow uses an actual application build. Its tests exercise isolated account/provider fixtures; no result from that workflow should be described as a live bank, mailbox, health-device or production deployment acceptance.

## Required live Connections matrix

The complete 27-provider acceptance matrix, existing real-account observations and remaining credential/device requirements are maintained in [Connections verification](../connectors/verification-2026-12-18.md): Gmail, Google Drive, Google Calendar, GitHub, Notion, Slack, Outlook, Outlook Calendar, Microsoft Teams, OneDrive, Linear, Android Health Connect, Apple Health, eToro, Excalidraw, Granola, HyperFrames by HeyGen, Interactive Brokers, Meltwater, Mixpanel, Oura, Plaid, SharePoint, Tana, Vercel, Webull and Wix.

For each provider, acceptance requires the appropriate connected account or device, a successful authorized read of a known item/value, source identity, and the relevant revoked/missing-permission behavior. A directory card, configured secret, successful OAuth redirect, empty-result search or mocked response alone is insufficient for complete acceptance.

## Release gate

1. Finish the combined PR, with applicable checks green on its current commit.
2. Merge the reviewed candidate and build the immutable production image for the exact resulting main commit through the existing release workflow.
3. Verify the new revision's health and compiled provenance before moving traffic. Preserve the current revision as rollback.
4. Verify `kovagpt.com` reports the deployed commit, then exercise the changed UI and authorized live provider paths on that revision.
5. Record remaining consent, credential, entitlement and device requirements honestly. Deactivate obsolete zero-traffic revisions only after production verification, preserving rollback.

The owner has authorized this release sequence. Production identity and the deployment path are recorded in [release capability](../azure/release-capability-2026-12-18.md). This document itself is a scope and acceptance record, not proof that release steps have completed.
