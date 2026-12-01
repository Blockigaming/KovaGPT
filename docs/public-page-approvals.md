# Public website page approvals

Single pull request: #798. Approval here records the owner's design decision only; production release still requires passing checks and verification.

| Page                         | Route            | Prior design approval            | Final interaction review | Production |
| ---------------------------- | ---------------- | -------------------------------- | ------------------------ | ---------- |
| 001 — KovaGPT Support        | /contact-support | Approved                         | Approved                 | Pending    |
| 002 — Help Center            | /help            | Approved; 1,000 in-scope answers | Approved                 | Pending    |
| 003 — KovaGPT Service Status | /status          | Approved                         | Approved                 | Pending    |
| 004 — Privacy Policy         | /privacy         | Approved                         | Approved                 | Pending    |
| 005 — Terms of Service       | /terms           | Approved                         | Approved                 | Pending    |
| 006 — Refund Policy          | /refund          | Approved                         | Approved                 | Pending    |
| 007 — Legal and policies     | /legal           | Approved                         | Pending — current        | Pending    |

The status dashboard measures application liveness only. Provider availability and incident history are not monitored by the existing health endpoint. No fictional incident data or uptime is displayed.

## Owner's design standard

Use the existing Kova DM Sans font asset for primary page headings. Retain subtle desktop hover feedback and visible keyboard focus, without scroll-linked progress bars, scroll-triggered entrance animations, parallax, pointer-tracking gradients, or movement-based hover effects. Decorative scroll motion is disabled by default in the shared public shell. Only main advertising pages may explicitly opt in after their individual design reviews. Do not add scroll animations to support, legal, documentation, or utility pages. Do not modify the main application or separately owned routes.

The Privacy Policy review changes presentation and navigation only. Preserve the existing policy text and last-updated date; legal and product-policy accuracy require separate review.

Functional scroll-aware section highlighting and sticky contents navigation are retained on the Privacy Policy. These are navigation features, not decorative scroll animations.

All public pages require light and dark theme verification at desktop and mobile widths, including text contrast, hover and focus states, complete readable content without clipping, and the owner-supplied `/kova-logo.png` through `NovaLogo`. Previously approved designs remain subject to this verification before release. The first five designs were approved after the mobile revisions, subject to the final Help Center heading spacing correction.

Design captures are independent of release validation: the Public design captures workflow renders the actual source using the development server, producing four full-page images per reviewed route. Release checks remain separate and mandatory before deployment.

Owner mobile review: hide popular searches on Support and Help Center phones; round Support search and shorten/widen its launch control; inset Help Center FAQ text and chevrons and refine topic selection; widen and round the shared Privacy and Terms mobile contents control. Service Status accepted unchanged. The owner approved these revisions, requesting only the mobile Help Center heading kerning correction. That correction retains Kova DM Sans and restores normal letter spacing and font kerning on phones.

## New pages and feature readiness

The public-site backlog includes both existing and missing pages. KovaGPT gift cards are a proposed feature, not an existing verified purchase or redemption service. No gift-card checkout, code generation, balance credit, or redemption behavior may be advertised as working until its product requirements, backend, payment and entitlement handling, access controls, and test evidence are approved. Keep proposed features out of public navigation and launch claims until they are ready. Changes to independently owned application, settings, connector, or billing functionality need explicit scope agreement.

## Functional acceptance for interactive pages

Design captures are necessary but not sufficient. Each interactive page needs a feature inventory and source-backed behavior, test coverage of every supported control and relevant state, and browser evidence in both themes and viewport classes. Verify loading, empty, success, error, retry, keyboard, permissions, and persistence states where applicable. For transactional or account-bound features, verify authorization, validation, idempotency, provider sandbox integration, and failure recovery without real charges or customer data. Use actual application and backend paths, not mock-only success evidence. Document untested dependencies and block production approval for incomplete required flows. Keep source tests, browser tests, and production smoke checks distinct from design captures.

Refund Policy is a presentation-only update of the existing policy, with no changes to refund eligibility, checkout, subscription cancellation, or billing processing.

## Complete master scope

The original owner-provided 25-section specification is retained in [the complete website sitemap and UI requirements](kovagpt-complete-website-sitemap.md). It is a historical planning snapshot; the current approval tracker governs implementation progress. Every named page, flow, and conditional future offering in that specification must remain in the master inventory, including public product and company pages, research, catalogs and directories, Academy, developer documentation, connections and plugins, policies, 445 dedicated help articles across 24 categories, comparison pages, the full advertiser platform, merchant pages, application and developer-console views, authentication and payment flows, and system utilities. The 1,000 existing Help Center answers do not replace the 445 planned dedicated articles.

Keep overlapping page names mapped to their canonical route rather than creating redundant pages. Existing work in separately owned application, sidebar, settings, connections management, developer console, and authentication/payment projects must be tracked as dependencies and coordinated with their owners; do not silently omit these rows or overwrite another workstream. Deep Research and Maps remain excluded. Kovas are specialized chats.

Additional explicitly requested future scope: KovaGPT gift-card overview, purchase and redemption experiences, gift-credit terms, and relevant help articles; public catalog and directory experiences with genuine data, search and filters where appropriate. Confirm feature specifications before implementation, and verify actual services before exposing them as usable.

Design direction: OpenAI/ChatGPT first, Claude second, Grok/x.ai third, using original KovaGPT brand assets. Richer marketing pages and catalogs may use original product demonstrations and restrained, purposeful motion inspired by those references after individual owner approval. Keep ordinary legal, support, utility and documentation pages static except functional navigation and interaction feedback. Use reduced-motion alternatives. No copied competitor branding.

Review one page at a time, in the same PR #798, starting with existing pages. Present genuine desktop light/dark and mobile light/dark captures for each; obtain owner design approval; separately require actual functional verification for interactive pages and production verification after release. No placeholder or simulated success may count as a functioning feature. Proposed offerings remain planned until the actual product exists and the required evidence is available.

Refund Policy mobile review: use a noticeably shorter and wider Open app pill (34px high, at least 112px wide, with a 44px touch area). Desktop and other approved pages are unchanged. Require actual geometry checks and updated screenshots in both themes before approval. Use this compact, wide launch-button treatment for subsequent public page reviews where appropriate.

Page 007 is the existing `/legal` directory. Preserve its noindex policy and all nine catalog entries; use canonical document links for Terms, Privacy and Refunds, with other entries clearly labeled as guidance. Add local search, keyboard and clear controls, no-results feedback, 34px × 112px mobile launch pill, four actual browser captures, and navigation/search verification in light and dark desktop/mobile. Do not create or publish new legal obligations on this page.

## Owner interaction-review requirement

Beginning with Page 007, provide the owner with actual browser captures of meaningful click-driven states in addition to the four default page views. Backfill Pages 001–007 before advancing. Show search focus, populated and empty results, cleared searches, topic and filter selection, expanded FAQ answers and guided help, form validation and relevant response states, status refresh and failure recovery, legal contents opening and anchor navigation, policy destination pages, and shared mobile navigation wherever applicable. Demonstrate each distinct interaction pattern in desktop light/dark and mobile light/dark. The owner requires every individually named control and distinct interaction state to be captured, not just one selected topic or a generic example. Exercise each named topic, shortcut, menu item and navigation destination. Repeated data-backed questions share the same native expand/collapse implementation; verify that all use the independent rounded surface and capture representative single-open, multiple-open and collapsed states, plus an expanded answer in each topic. Any missing individual evidence must be explicitly disclosed, not counted as approved. Native operating-system menus may not appear in Playwright screenshots: show their selected state instead.

Interaction evidence is generated by Playwright against the actual PR source. Every interaction capture has a state name, viewport, theme, URL, and evidence classification in its manifest. Deliberate network failure and support-form response fixtures are explicitly labeled as controlled browser scenarios, not proof of production outages or support delivery. Never send real support requests, charge customers, or use real personal data in design captures. Preserve existing approved layouts. Owner approval of page appearance is recorded separately from functional, integration, and production acceptance. Do not advance to Page 008 until the requested interaction-review evidence has been presented.

## Shared footer review

Remove the global Explore all pages directory from the footer on every route. Keep the six existing desktop link groups and mobile accordion controls. Capture the footer collapsed and each expanded group in both themes on the actual Support page. The shared footer must link directly to approved canonical routes (including `/contact-support` and `/legal`), and every subsequent page review must check relevant navigation and footer destinations. Maintain the underlying master inventory; removing the footer directory does not remove any planned page. Do not add links to unfinished or unavailable experiences as though they are live.

## Final seven-page review

The owner requested a fresh sequential approval pass, starting with Page 001 and not advancing until the current page is explicitly accepted. Preserve all seven prior design approvals as history, but do not treat them as final interaction approval. Standardize the compact mobile Open app control across the seven reviewed routes using the previously requested Refund Policy / Legal directory dimensions (34px visual height, 112px minimum width at standard phone widths, 44px touch target). Preserve the desktop button and separate application startup work. Verify smaller phones, larger phones and tablets. Capture real desktop neutral/hover pairs in both themes, representative click/tap states in both viewport classes and themes, shared menu opening and closing, actual launch destination, and the previously required shared footer states. A screenshot of the final destination does not establish transient loading-screen correctness; the separately owned application startup and any missing visual reference remain a separate verification dependency. Do not advance to Page 008 or deploy until the seven final reviews and required checks are complete.

## Owner scope expansion and Page 001 correction

The complete program includes every applicable item in all 25 sections of the retained master sitemap: the public site, articles and Academy, actual authenticated app and settings, developer documentation and console, functioning API endpoints and SDKs, live-capable integrations and their authorization/revocation/error flows, billing and account flows, trust and safety, advertising and merchant workflows, and native application experiences. The owner's latest pasted copy ends after section 8; retain sections 9–25 from the complete specification already in this repository. Deep Research and Maps remain excluded; Kovas are specialized chats. The historical statement that separately owned implementation work was outside this public PR does not exclude any such work from the overall completion target. Coordinate and link the existing implementation PRs rather than overwriting parallel changes or falsely marking dependencies complete. Conditional offerings remain unapproved until actually implemented and verified.

For Page 001, every expanded question must have its own softly filled, rounded surface with space between adjacent questions; multiple open questions must remain visibly separate. Provide actual images inline in the owner conversation for every supported control and state in desktop light/dark and mobile light/dark, with real mouse hover on desktops and real touch/tap on mobile. If a control is intentionally absent on one viewport, show and label the actual absence rather than invent a state. External native handoffs must be identified as such and cannot be counted as proof of delivery. No approval or release may be inferred from a screenshot or a green check alone. Do not advance until the owner explicitly approves the current page.

## Page 001 follow-up visual corrections

Align desktop search results with the pill-shaped search field (42rem maximum reading width); preserve mobile flow. Tighten the space between the no-results and contact surfaces to 16px. Use subtle theme-derived filled surfaces in both themes, including touch feedback. The shared footer follows the active theme rather than forcing a dark strip on light pages. The mobile navigation panel is inset 12px with all four corners rounded (20px); retain every navigation item and keyboard dismissal. Replace the root route's generic loading bars and account-resolution placeholders with the existing account-neutral HomeChatStartup component without bypassing authentication. The exact startup reference is not available in this review context; PR #799 owns the detailed startup composer/sidebar geometry. Review that dependency before claiming visual equivalence. Capture the actual startup when observed and wait for the real signed-out landing destination before labeling an image as a destination. No new approval is implied by this correction.

## Startup capture reliability

The first corrected browser run passed 32 of 37 tests. Five failures occurred in the temporary startup capture when the startup element unmounted before scrolling could finish; the ordinary page state had already rendered. Keep settled destination checks on every reviewed route. Capture the transient home surface separately in four fresh browser contexts by holding the real lazy-loaded guest landing module, verifying the inert startup surface before and after the image, and releasing the module before asserting the actual signed-out landing page. Label this controlled module delay explicitly; it is not production timing or authenticated-session evidence. All existing required checks remain enabled.

## Page 001 mobile-menu-only refinement

The owner accepted the direction of the other Page 001 corrections and requested a change only to example 5. Replace the 12px inset, outlined panel with a borderless surface inset 4px, directly below the existing header line. Keep all four corners rounded (22px), widen the bottom Open KovaGPT action, and preserve the existing header controls and navigation behavior. Show only the updated menu in both mobile themes for explicit approval; do not reopen unchanged page states or advance to Page 002 before the owner approves this revision. Existing CI and startup verification remain required.

Final menu spacing refinement: increase only the padding below the bottom Open KovaGPT action from 6px to 12px. Keep the panel's width, top alignment, corner radius, borderless styling and action geometry unchanged. Verify the gap in both mobile themes before approval.

## Page 001 approval and Page 002 review

The owner explicitly approved Page 001's final visual design after the 12px bottom-spacing revision and requested proceeding to Page 002. Page 001 visual approval is recorded; integrated browser checks, exact startup-reference equivalence and production verification remain separate outstanding gates. Page 002 is the active review. Preserve its existing 1,000 in-scope answers, category controls, guided troubleshooting and contact form. Review actual captures of applicable interactions in all four theme/viewport combinations; reuse previously accepted shared components, including the revised mobile navigation, without reopening their design approval. No Page 003 approval or production release is implied.

## Page 002 owner refinement

Keep all unrequested Help Center states unchanged. Restore natural heading kerning, maintain a pill search field at rest and on focus with a thin focus treatment, use matching 14px topic and results headings on phones with a 6px gap above answers, and align answer text with question insets. Shift the complete no-results contents down 6px without increasing the box height; keep a wide pill on Show more answers, including hover. Restyle guided troubleshooting as a single rounded section with separate labeled fields, a responsive two-column/one-column grid, and a readable recommendations surface. Give the light-mode contact form a quiet gray card while retaining the existing dark design. Capture the affected states in both desktop and mobile themes, including the complete troubleshooting panel. No Page 002 approval yet.

## Website request destinations

Support and bug submissions retain the server-owned support@kovagpt.com recipient. Enterprise inquiries from the shared pricing dialog and the sales inquiry preparation route submit to the same bounded public request endpoint using a validated enterprise variant and a separate fixed developer@kovagpt.com template. No browser-supplied recipient is trusted. Existing rate limiting, body limits, honeypot validation and queue-enable gating apply. A successful response means acceptance into the existing email queue, not proven inbox delivery. Unconfirmed submissions cannot be automatically retried. Unavailable external program pages remain clearly labeled as unavailable rather than falsely claiming applications were sent. Verify these changes in CI and prove mailbox/queue delivery before production approval; no live messages or purchases were made during this review.

## Page 002 follow-up: centered guide, arrow alignment and footer evidence

Move the troubleshooting panel outside the two-column answer grid and center its existing 48rem reading surface relative to the page. Use a single question/answer inset and a normal-flow paragraph, preserving actual answer text and inline highlighting without artificial spaces. Give FAQ chevrons a dedicated fixed grid column; use one anchored decorative arrow per native guide/category select and align the searchable support-topic trigger. Keep the canonical six-group footer after content, including when Show more answers grows the list. Require footer visibility and position checks on all seven reviewed routes and separate full-page and footer captures after loading more answers in all four views. Show only these changed states for owner approval. Do not infer approval of Page 002 or alter the approved Page 001 design.

Capture-only correction: tall element screenshots previously allowed the sticky header to appear across the middle of a footer. Make the header static only during element evidence capture; viewport screenshots retain its normal behavior. Start full-page captures at scroll position zero. Verify the approved Help Center heading’s positive 0.005em tracking instead of the obsolete exact normal letter-spacing assertion.

Page 002 expanded-answer spacing: increase the top padding of the answer region from 6px to 18px across desktop and mobile, retaining horizontal insets, bottom padding, text styles, question geometry and footer. Verify the actual separation between question text and answer text and capture only the updated expanded-answer state for owner approval.

## Page 002 approval and Page 003 review

The owner approved Page 002 after reviewing the 18px expanded-answer top padding and requested advancing. Record final visual approval, not production approval. Page 003 Service Status is now the active interaction review. Preserve the existing status design and truthful liveness-only scope; show real health responses, pending/retry states and controlled network failure, the health endpoint destination, both Help Center and Contact support links, and applicable desktop hover states. Reuse previously approved common navigation and footer. Do not move to Page 004 without explicit approval.

## Page 003 approval and Page 004 review

The owner approved Page 003's Service Status visual design. Record that approval independently of the pending integrated navigation and release checks. Page 004 Privacy Policy is the active review. Preserve all policy language and dates; review only presentation, contents navigation, scroll tracking, links, footer and keyboard interactions. Previously approved common controls remain accepted. Do not advance to Page 005 without explicit approval.

## Page 004 approval and Page 005 review

The owner approved Page 004's Privacy Policy visual and navigation review. Integrated and production checks remain independent. Page 005 Terms of Service is now the active review; preserve its wording and date and review the eleven-section contents navigation, section selection, keyboard and pointer feedback, endnote links, and complete footer. Do not advance to Page 006 without explicit owner approval.

## Page 005 approval and Page 006 review

The owner approved Page 005's Terms of Service visual review. The observed desktop active-section highlight mismatch in the shared legal contents navigation remains a functional correction and verification gate before release; visual approval does not waive it. Page 006 Refund Policy is now the active review. Preserve the three sections, policy wording, and existing support email destination. Review contents navigation, section selection, back-to-top, support email and endnote links, applicable hover/focus states, and the complete footer. Do not advance to Page 007 without explicit owner approval.

## Page 006 approval and shared footer wordmark correction

The owner approved Page 006 and requested only the KovaGPT wordmark in the shared footer use the existing Kova DM Sans font instead of the serif reference typography. Apply the correction at PublicFooter's shared stylesheet so all six accepted pages, Page 007, and future pages using this component receive it in light and dark themes at desktop and mobile widths. Leave the logo, wordmark size and weight, footer structure, links, other typography, policy copy and all other approved styling unchanged. Check the actual loaded font family on every reviewed route. Page 007 Legal and policies is now in active review; Pages 001–006 retain their visual approvals, subject to this requested brand correction and independent functional/release gates.

## Page 007 owner corrections

Keep the approved directory search, navigation and footer design. Give every policy card at least two lines of description space and equal row heights within each section; expand the three shortest navigation summaries without changing the governing legal documents. Restore inherited light/dark colors on catalog legal guidance pages, including their text, contents control and cards. Add a destination-specific inert Contact support loading layout using the same public header, nine-topic grid, contact area and footer; the settled Support page remains unchanged. Capture actual settled destinations rather than transient generic loading, and exercise delayed real module loading separately. Page 007 remains pending owner approval. Existing production and functional verification gates remain in force.

Page 007 horizontal-spacing follow-up: the earlier element-only overview cropped away the existing viewport gutters. Correct that evidence framing and increase actual outer spacing to at least 24px on phones and 40px at desktop/tablet widths, accounting for safe areas. Preserve full-width page gutters in screenshots, add more space between directory cards, use a dedicated arrow column, and give every directory/guidance card sufficient inner padding without hiding overflowing text. Test actual viewport and child-content bounds in both themes at 320, 390, 768 and 1440px, including all six linked guidance pages. Previously accepted page layouts, the settled Support page, and its matching pending geometry remain unchanged.

Page 007 mobile-only refinement: preserve all desktop declarations and other approved routes. Use explicit Kova display typography (32/38px), a 20/26px section hierarchy, 16/22px card titles and 14/21px descriptions, 24px rounded policy cards, 24px page gutters and fully rounded search/action controls. Legal guidance uses the same phone heading hierarchy, 15/24px reading text and 24px reading cards; its contents control follows the approved mobile legal outline and its compact header launch follows the previously approved header. Capture the actual app with its bundled fonts in a first-pass mobile evidence test rather than reconstructing screenshots; keep all remaining interaction tests mandatory and independently reported. No additional desktop styling or policy copy changes. Page 007 remains pending owner approval.

## Verification repairs after mobile review

The genuine Page 007 mobile review passed both themes in c36145eb. The remaining public interaction suite passed 51 cases and failed two: Vite reported aborted incoming development requests and its error overlay intercepted the Support email hover and Terms contents click. Use the built application for settled interaction evidence; retain the real dev-module delay checks independently, with no force clicks, overlay suppression or skipped coverage. The assistant core Help regression expected the retired heading and textbox role rather than the actual approved Help Center heading and searchbox. Update those exact assertions and preserve the rest of the end-to-end workflow. The 320px composer test observed two inert startup surfaces before account readiness; require the real editable composer and disappearance of startup markup before asserting its geometry. Resolve formatting in the five reported files; use the pinned formatter to report any exact remaining source diff. All original required checks remain mandatory. No mobile or desktop visual declarations, auth authority, or policy copy change in this repair.
