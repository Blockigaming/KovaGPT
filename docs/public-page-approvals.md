# Public website page approvals

Single pull request: #798. Approval here records the owner's design decision only; production release still requires passing checks and verification.

| Page | Route | Design review | Production |
| --- | --- | --- | --- |
| 001 — KovaGPT Support | /contact-support | Approved | Pending |
| 002 — Help Center | /help | Approved; 1,000 in-scope answers | Pending |
| 003 — KovaGPT Service Status | /status | Approved | Pending |
| 004 — Privacy Policy | /privacy | Approved | Pending |
| 005 — Terms of Service | /terms | Approved | Pending |
| 006 — Refund Policy | /refund | Awaiting approval | Pending |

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
